import "server-only";
import { and, asc, count, eq, isNull, max, ne } from "drizzle-orm";
import type { MembershipContext } from "@/server/auth-guard";
import type { Transaction } from "@/server/db";
import { tenantScope, withTenant } from "@/server/db/tenant";
import { board, task, type Board } from "@/server/db/schema";
import { UserError } from "@/server/errors";
import { assertProjectInWorkspace } from "./projects";

export const DEFAULT_BOARD_NAME = "General";
export const MAX_BOARDS_PER_PROJECT = 50;

export type BoardSummary = Board & { taskCount: number };

/** A project's boards in display order, with how many live tasks each holds. */
export async function listBoards(
  ctx: MembershipContext,
  projectId: string,
): Promise<BoardSummary[]> {
  return withTenant(tenantScope(ctx), async (tx) => {
    const boards = await tx
      .select()
      .from(board)
      .where(
        and(
          eq(board.workspaceId, ctx.workspace.id),
          eq(board.projectId, projectId),
        ),
      )
      .orderBy(asc(board.sortOrder), asc(board.createdAt));

    const counts = await tx
      .select({ boardId: task.boardId, total: count() })
      .from(task)
      .where(
        and(
          eq(task.workspaceId, ctx.workspace.id),
          eq(task.projectId, projectId),
          isNull(task.deletedAt),
        ),
      )
      .groupBy(task.boardId);
    const byBoard = new Map(counts.map((c) => [c.boardId, Number(c.total)]));

    return boards.map((b) => ({ ...b, taskCount: byBoard.get(b.id) ?? 0 }));
  });
}

export type WorkspaceBoard = {
  id: string;
  projectId: string;
  name: string;
  createdBy: string;
};

/**
 * Every board in the workspace, grouped by project in display order: for the
 * sidebar and the screens that ask where new tasks should go.
 */
export async function listWorkspaceBoards(
  ctx: MembershipContext,
): Promise<WorkspaceBoard[]> {
  return withTenant(tenantScope(ctx), (tx) =>
    tx
      .select({
        id: board.id,
        projectId: board.projectId,
        name: board.name,
        createdBy: board.createdBy,
      })
      .from(board)
      .where(eq(board.workspaceId, ctx.workspace.id))
      .orderBy(
        asc(board.projectId),
        asc(board.sortOrder),
        asc(board.createdAt),
      ),
  );
}

/**
 * The board a task lands on when none is named: the project's first board.
 * Creates "General" if a project somehow has none, so a task can always be
 * saved.
 */
export async function defaultBoardId(
  tx: Transaction,
  workspaceId: string,
  projectId: string,
  userId: string,
): Promise<string> {
  const [first] = await tx
    .select({ id: board.id })
    .from(board)
    .where(
      and(eq(board.workspaceId, workspaceId), eq(board.projectId, projectId)),
    )
    .orderBy(asc(board.sortOrder), asc(board.createdAt))
    .limit(1);
  if (first) return first.id;
  const [created] = await tx
    .insert(board)
    .values({
      workspaceId,
      projectId,
      name: DEFAULT_BOARD_NAME,
      createdBy: userId,
    })
    .returning({ id: board.id });
  return created.id;
}

/** Throws unless `boardId` belongs to `projectId` in this workspace. */
export async function assertBoardInProject(
  tx: Transaction,
  workspaceId: string,
  projectId: string,
  boardId: string,
): Promise<void> {
  const [row] = await tx
    .select({ id: board.id })
    .from(board)
    .where(
      and(
        eq(board.id, boardId),
        eq(board.workspaceId, workspaceId),
        eq(board.projectId, projectId),
      ),
    )
    .limit(1);
  if (!row) throw new UserError("That board isn't part of this project.");
}

export async function createBoard(
  ctx: MembershipContext,
  input: { projectId: string; name: string },
): Promise<Board> {
  return withTenant(tenantScope(ctx), async (tx) => {
    await assertProjectInWorkspace(tx, ctx.workspace.id, input.projectId);

    const [{ total }] = await tx
      .select({ total: count() })
      .from(board)
      .where(
        and(
          eq(board.workspaceId, ctx.workspace.id),
          eq(board.projectId, input.projectId),
        ),
      );
    if (Number(total) >= MAX_BOARDS_PER_PROJECT) {
      throw new UserError(
        `A project can have at most ${MAX_BOARDS_PER_PROJECT} boards.`,
      );
    }

    const [{ value }] = await tx
      .select({ value: max(board.sortOrder) })
      .from(board)
      .where(
        and(
          eq(board.workspaceId, ctx.workspace.id),
          eq(board.projectId, input.projectId),
        ),
      );

    const [created] = await tx
      .insert(board)
      .values({
        workspaceId: ctx.workspace.id,
        projectId: input.projectId,
        name: input.name,
        sortOrder: (value ?? 0) + 1,
        createdBy: ctx.user.id,
      })
      .returning();
    return created;
  });
}

/** Whether this person may rename or delete the board: admins and its creator. */
export function canManageBoard(
  ctx: Pick<MembershipContext, "user" | "member">,
  createdBy: string,
): boolean {
  return ctx.member.role === "admin" || createdBy === ctx.user.id;
}

/** Loads a board of this workspace that the caller may rename or delete. */
async function boardToManage(
  tx: Transaction,
  ctx: MembershipContext,
  boardId: string,
): Promise<Board> {
  const [found] = await tx
    .select()
    .from(board)
    .where(and(eq(board.id, boardId), eq(board.workspaceId, ctx.workspace.id)))
    .limit(1);
  if (!found) throw new UserError("That board no longer exists.");
  if (!canManageBoard(ctx, found.createdBy)) {
    throw new UserError(
      "Only an admin or the person who created this board can change it.",
    );
  }
  return found;
}

export async function renameBoard(
  ctx: MembershipContext,
  input: { boardId: string; name: string },
): Promise<void> {
  await withTenant(tenantScope(ctx), async (tx) => {
    const found = await boardToManage(tx, ctx, input.boardId);
    await tx
      .update(board)
      .set({ name: input.name, updatedAt: new Date() })
      .where(eq(board.id, found.id));
  });
}

/** How many live tasks a board holds (for the delete confirmation). */
export async function countBoardTasks(
  ctx: MembershipContext,
  boardId: string,
): Promise<number> {
  const [row] = await withTenant(tenantScope(ctx), (tx) =>
    tx
      .select({ total: count() })
      .from(task)
      .where(
        and(
          eq(task.workspaceId, ctx.workspace.id),
          eq(task.boardId, boardId),
          isNull(task.deletedAt),
        ),
      ),
  );
  return Number(row?.total ?? 0);
}

export type DeleteBoardInput = {
  boardId: string;
  /** Move the board's tasks here (another board of the same project)… */
  moveToBoardId?: string | null;
  /** …or delete them along with the board. */
  deleteTasks?: boolean;
};

/**
 * Delete a board, either moving its tasks to another board of the project or
 * deleting them too (the same soft delete as deleting a task by hand). The
 * last board of a project can't go: a project always has somewhere to put
 * tasks.
 */
export async function deleteBoard(
  ctx: MembershipContext,
  input: DeleteBoardInput,
): Promise<{ movedTasks: number; deletedTasks: number }> {
  return withTenant(tenantScope(ctx), async (tx) => {
    const target = await boardToManage(tx, ctx, input.boardId);

    let destination: string;
    if (input.deleteTasks) {
      const [other] = await tx
        .select({ id: board.id })
        .from(board)
        .where(
          and(
            eq(board.workspaceId, ctx.workspace.id),
            eq(board.projectId, target.projectId),
            ne(board.id, target.id),
          ),
        )
        .orderBy(asc(board.sortOrder), asc(board.createdAt))
        .limit(1);
      if (!other) {
        throw new UserError(
          "A project needs at least one board. Rename this one instead.",
        );
      }
      destination = other.id;
    } else {
      if (!input.moveToBoardId) {
        throw new UserError("Choose a board to move the tasks to.");
      }
      if (input.moveToBoardId === target.id) {
        throw new UserError("Choose a different board to move the tasks to.");
      }
      await assertBoardInProject(
        tx,
        ctx.workspace.id,
        target.projectId,
        input.moveToBoardId,
      );
      destination = input.moveToBoardId;
    }

    const now = new Date();
    const liveOnBoard = and(
      eq(task.workspaceId, ctx.workspace.id),
      eq(task.boardId, target.id),
      isNull(task.deletedAt),
    );
    let movedTasks = 0;
    let deletedTasks = 0;
    if (input.deleteTasks) {
      const deleted = await tx
        .update(task)
        .set({ deletedAt: now })
        .where(liveOnBoard)
        .returning({ id: task.id });
      deletedTasks = deleted.length;
    } else {
      const moved = await tx
        .update(task)
        .set({ boardId: destination, updatedAt: now })
        .where(liveOnBoard)
        .returning({ id: task.id });
      movedTasks = moved.length;
    }

    // Tasks deleted earlier still point at the board; park them on the
    // destination so the board itself can be removed.
    await tx
      .update(task)
      .set({ boardId: destination })
      .where(
        and(
          eq(task.workspaceId, ctx.workspace.id),
          eq(task.boardId, target.id),
        ),
      );

    await tx.delete(board).where(eq(board.id, target.id));
    return { movedTasks, deletedTasks };
  });
}
