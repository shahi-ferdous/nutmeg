import "server-only";
import { and, asc, count, eq, isNull, max } from "drizzle-orm";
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

export type WorkspaceBoard = { id: string; projectId: string; name: string };

/**
 * Every board in the workspace, grouped by project in display order: for the
 * sidebar and the screens that ask where new tasks should go.
 */
export async function listWorkspaceBoards(
  ctx: MembershipContext,
): Promise<WorkspaceBoard[]> {
  return withTenant(tenantScope(ctx), (tx) =>
    tx
      .select({ id: board.id, projectId: board.projectId, name: board.name })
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

/**
 * Delete a board. Its tasks are moved to `moveToBoardId` (another board of the
 * same project), never deleted. The last board of a project can't go.
 */
export async function deleteBoard(
  ctx: MembershipContext,
  input: { boardId: string; moveToBoardId: string },
): Promise<{ movedTasks: number }> {
  if (input.boardId === input.moveToBoardId) {
    throw new UserError("Choose a different board to move the tasks to.");
  }
  return withTenant(tenantScope(ctx), async (tx) => {
    const target = await boardToManage(tx, ctx, input.boardId);

    await assertBoardInProject(
      tx,
      ctx.workspace.id,
      target.projectId,
      input.moveToBoardId,
    );

    const moved = await tx
      .update(task)
      .set({ boardId: input.moveToBoardId, updatedAt: new Date() })
      .where(
        and(
          eq(task.workspaceId, ctx.workspace.id),
          eq(task.boardId, target.id),
        ),
      )
      .returning({ id: task.id });

    await tx.delete(board).where(eq(board.id, target.id));
    return { movedTasks: moved.length };
  });
}
