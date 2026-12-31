import "server-only";
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { RichTextDoc } from "@/lib/richtext";
import { RANK_STEP, rankBetween, ranksByPosition } from "@/lib/rank";
import type { MembershipContext } from "@/server/auth-guard";
import type { Transaction } from "@/server/db";
import { tenantScope, withTenant } from "@/server/db/tenant";
import { UserError } from "@/server/errors";
import { linkEmbeddedAttachments } from "./attachment-links";
import { assertBoardInProject, defaultBoardId } from "./boards";
import {
  attachment,
  board,
  project,
  status,
  task,
  taskLink,
  taskType,
  user,
  workspaceMember,
  type Task,
  type TaskLinkType,
} from "@/server/db/schema";

export type TaskCardData = {
  id: string;
  title: string;
  projectId: string;
  statusId: string;
  boardId: string;
  deadline: Date | null;
  rank: number;
  taskType: { id: string; name: string; color: string } | null;
  assignee: { id: string; name: string; image: string | null } | null;
  /** Who added the task. Always set: the column is required. */
  creator: { id: string; name: string; image: string | null };
  createdAt: Date;
  linkCount: number;
};

/** The person who created the task, joined alongside the assignee. */
const creator = alias(user, "creator");

const taskCardSelection = {
  id: task.id,
  title: task.title,
  projectId: task.projectId,
  statusId: task.statusId,
  boardId: task.boardId,
  deadline: task.deadline,
  rank: task.rank,
  taskTypeId: taskType.id,
  taskTypeName: taskType.name,
  taskTypeColor: taskType.color,
  assigneeId: user.id,
  assigneeName: user.name,
  assigneeImage: user.image,
  creatorId: creator.id,
  creatorName: creator.name,
  creatorImage: creator.image,
  createdAt: task.createdAt,
};

type TaskCardRow = {
  id: string;
  title: string;
  projectId: string;
  statusId: string;
  boardId: string;
  deadline: Date | null;
  rank: number;
  taskTypeId: string | null;
  taskTypeName: string | null;
  taskTypeColor: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  assigneeImage: string | null;
  creatorId: string;
  creatorName: string;
  creatorImage: string | null;
  createdAt: Date;
};

function toTaskCard(row: TaskCardRow, linkCount = 0): TaskCardData {
  return {
    id: row.id,
    title: row.title,
    projectId: row.projectId,
    statusId: row.statusId,
    boardId: row.boardId,
    deadline: row.deadline,
    rank: row.rank,
    taskType:
      row.taskTypeId && row.taskTypeName
        ? {
            id: row.taskTypeId,
            name: row.taskTypeName,
            color: row.taskTypeColor ?? "#64748b",
          }
        : null,
    assignee:
      row.assigneeId && row.assigneeName
        ? {
            id: row.assigneeId,
            name: row.assigneeName,
            image: row.assigneeImage,
          }
        : null,
    creator: {
      id: row.creatorId,
      name: row.creatorName,
      image: row.creatorImage,
    },
    createdAt: row.createdAt,
    linkCount,
  };
}

/** Count of incoming + outgoing links for a set of tasks. */
async function linkCountsFor(
  tx: Transaction,
  workspaceId: string,
  taskIds: string[],
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (taskIds.length === 0) return counts;

  const outgoing = await tx
    .select({ taskId: taskLink.sourceTaskId, total: count() })
    .from(taskLink)
    .where(
      and(
        eq(taskLink.workspaceId, workspaceId),
        inArray(taskLink.sourceTaskId, taskIds),
      ),
    )
    .groupBy(taskLink.sourceTaskId);

  const incoming = await tx
    .select({ taskId: taskLink.targetTaskId, total: count() })
    .from(taskLink)
    .where(
      and(
        eq(taskLink.workspaceId, workspaceId),
        inArray(taskLink.targetTaskId, taskIds),
      ),
    )
    .groupBy(taskLink.targetTaskId);

  for (const row of [...outgoing, ...incoming]) {
    counts.set(row.taskId, (counts.get(row.taskId) ?? 0) + Number(row.total));
  }

  return counts;
}

async function withLinkCounts(
  tx: Transaction,
  workspaceId: string,
  rows: TaskCardRow[],
): Promise<TaskCardData[]> {
  const counts = await linkCountsFor(
    tx,
    workspaceId,
    rows.map((r) => r.id),
  );
  return rows.map((row) => toTaskCard(row, counts.get(row.id) ?? 0));
}

export type TaskQuery = {
  projectId?: string;
  assigneeId?: string | null;
  statusIds?: string[];
  taskTypeIds?: string[];
  search?: string;
  includeCompleted?: boolean;
};

export async function listTasks(
  ctx: MembershipContext,
  query: TaskQuery,
): Promise<TaskCardData[]> {
  return withTenant(tenantScope(ctx), async (tx) => {
    const conditions = [
      eq(task.workspaceId, ctx.workspace.id),
      isNull(task.deletedAt),
    ];

    if (query.projectId) conditions.push(eq(task.projectId, query.projectId));
    if (query.assigneeId)
      conditions.push(eq(task.assigneeId, query.assigneeId));
    if (query.statusIds?.length) {
      conditions.push(inArray(task.statusId, query.statusIds));
    }
    if (query.taskTypeIds?.length) {
      conditions.push(inArray(task.taskTypeId, query.taskTypeIds));
    }
    if (query.search) {
      conditions.push(
        sql`${task.title} ilike ${"%" + query.search.replace(/[%_]/g, "") + "%"}`,
      );
    }
    if (!query.includeCompleted) {
      conditions.push(sql`${status.category} <> 'done'`);
    }

    const rows = await tx
      .select(taskCardSelection)
      .from(task)
      .leftJoin(taskType, eq(taskType.id, task.taskTypeId))
      .leftJoin(user, eq(user.id, task.assigneeId))
      .innerJoin(creator, eq(creator.id, task.createdBy))
      .innerJoin(status, eq(status.id, task.statusId))
      .where(and(...conditions))
      .orderBy(asc(task.rank), asc(task.createdAt));

    return withLinkCounts(tx, ctx.workspace.id, rows);
  });
}

export async function listMyTasks(
  ctx: MembershipContext,
): Promise<TaskCardData[]> {
  return withTenant(tenantScope(ctx), async (tx) => {
    const rows = await tx
      .select(taskCardSelection)
      .from(task)
      .leftJoin(taskType, eq(taskType.id, task.taskTypeId))
      .leftJoin(user, eq(user.id, task.assigneeId))
      .innerJoin(creator, eq(creator.id, task.createdBy))
      .where(
        and(
          eq(task.workspaceId, ctx.workspace.id),
          eq(task.assigneeId, ctx.user.id),
          isNull(task.deletedAt),
        ),
      )
      .orderBy(sql`${task.deadline} asc nulls last`, desc(task.updatedAt));

    return withLinkCounts(tx, ctx.workspace.id, rows);
  });
}

async function assertStatusInProject(
  tx: Transaction,
  workspaceId: string,
  projectId: string,
  statusId: string,
): Promise<void> {
  const rows = await tx
    .select({ id: status.id })
    .from(status)
    .where(
      and(
        eq(status.id, statusId),
        eq(status.projectId, projectId),
        eq(status.workspaceId, workspaceId),
      ),
    )
    .limit(1);
  if (rows.length === 0) throw new Error("Status does not belong to project");
}

async function assertProjectInWorkspace(
  tx: Transaction,
  workspaceId: string,
  projectId: string,
): Promise<void> {
  const rows = await tx
    .select({ id: project.id })
    .from(project)
    .where(and(eq(project.id, projectId), eq(project.workspaceId, workspaceId)))
    .limit(1);
  if (rows.length === 0) throw new Error("Project not found");
}

/**
 * Rank that puts a task at the top of its column: new tasks (and tasks moved
 * to another status) show first, so nothing new gets lost at the bottom.
 */
async function topRankInColumn(
  tx: Transaction,
  workspaceId: string,
  projectId: string,
  statusId: string,
): Promise<number> {
  const [row] = await tx
    .select({ rank: task.rank })
    .from(task)
    .where(
      and(
        eq(task.workspaceId, workspaceId),
        eq(task.projectId, projectId),
        eq(task.statusId, statusId),
        isNull(task.deletedAt),
      ),
    )
    .orderBy(asc(task.rank))
    .limit(1);
  return row ? row.rank - RANK_STEP : RANK_STEP;
}

export type CreateTaskInput = {
  projectId: string;
  statusId: string;
  /** Defaults to the project's first board. */
  boardId?: string | null;
  title: string;
  description?: RichTextDoc | null;
  taskTypeId?: string | null;
  assigneeId?: string | null;
  deadline?: Date | null;
};

export async function createTask(
  ctx: MembershipContext,
  input: CreateTaskInput,
): Promise<Task> {
  return withTenant(tenantScope(ctx), async (tx) => {
    await assertProjectInWorkspace(tx, ctx.workspace.id, input.projectId);
    await assertStatusInProject(
      tx,
      ctx.workspace.id,
      input.projectId,
      input.statusId,
    );

    const boardId = await resolveBoard(
      tx,
      ctx,
      input.projectId,
      input.boardId ?? null,
    );

    const rank = await topRankInColumn(
      tx,
      ctx.workspace.id,
      input.projectId,
      input.statusId,
    );

    const [created] = await tx
      .insert(task)
      .values({
        workspaceId: ctx.workspace.id,
        projectId: input.projectId,
        statusId: input.statusId,
        boardId,
        title: input.title,
        description: input.description ?? null,
        taskTypeId: input.taskTypeId ?? null,
        assigneeId: input.assigneeId ?? null,
        deadline: input.deadline ?? null,
        rank,
        createdBy: ctx.user.id,
      })
      .returning();

    await linkEmbeddedAttachments(tx, {
      workspaceId: ctx.workspace.id,
      taskId: created.id,
      projectId: created.projectId,
      doc: created.description,
    });

    return created;
  });
}

async function resolveBoard(
  tx: Transaction,
  ctx: MembershipContext,
  projectId: string,
  boardId: string | null,
): Promise<string> {
  if (boardId) {
    await assertBoardInProject(tx, ctx.workspace.id, projectId, boardId);
    return boardId;
  }
  return defaultBoardId(tx, ctx.workspace.id, projectId, ctx.user.id);
}

export const MAX_BATCH_TASKS = 200;

export type BatchTaskItem = {
  title: string;
  description?: RichTextDoc | null;
  taskTypeId?: string | null;
  assigneeId?: string | null;
  deadline?: Date | null;
  /** Defaults to the batch's `statusId`. */
  statusId?: string | null;
};

/**
 * Creates many tasks in one project in a single transaction (all or nothing).
 * The new tasks go to the top of their columns, keeping the order given.
 * Referenced statuses, task types and assignees are validated once.
 */
export async function createTasks(
  ctx: MembershipContext,
  input: {
    projectId: string;
    statusId: string;
    boardId?: string | null;
    items: BatchTaskItem[];
  },
): Promise<Task[]> {
  if (input.items.length === 0) return [];
  if (input.items.length > MAX_BATCH_TASKS) {
    throw new UserError(`Create at most ${MAX_BATCH_TASKS} tasks at a time.`);
  }

  return withTenant(tenantScope(ctx), async (tx) => {
    await assertProjectInWorkspace(tx, ctx.workspace.id, input.projectId);

    const statusIds = new Set<string>([input.statusId]);
    const typeIds = new Set<string>();
    const assigneeIds = new Set<string>();
    for (const item of input.items) {
      if (item.statusId) statusIds.add(item.statusId);
      if (item.taskTypeId) typeIds.add(item.taskTypeId);
      if (item.assigneeId) assigneeIds.add(item.assigneeId);
    }
    for (const id of statusIds) {
      await assertStatusInProject(tx, ctx.workspace.id, input.projectId, id);
    }
    if (typeIds.size > 0) {
      const found = await tx
        .select({ id: taskType.id })
        .from(taskType)
        .where(
          and(
            eq(taskType.workspaceId, ctx.workspace.id),
            inArray(taskType.id, [...typeIds]),
          ),
        );
      if (found.length !== typeIds.size) {
        throw new UserError("One of the task types no longer exists.");
      }
    }
    if (assigneeIds.size > 0) {
      const found = await tx
        .select({ userId: workspaceMember.userId })
        .from(workspaceMember)
        .where(
          and(
            eq(workspaceMember.workspaceId, ctx.workspace.id),
            inArray(workspaceMember.userId, [...assigneeIds]),
          ),
        );
      if (found.length !== assigneeIds.size) {
        throw new UserError("One of the assignees is not in this workspace.");
      }
    }

    const boardId = await resolveBoard(
      tx,
      ctx,
      input.projectId,
      input.boardId ?? null,
    );

    // Stack the batch above what's already in each column, first item on top.
    const perStatus = new Map<string, number>();
    for (const item of input.items) {
      const id = item.statusId ?? input.statusId;
      perStatus.set(id, (perStatus.get(id) ?? 0) + 1);
    }
    const nextRank = new Map<string, number>();
    for (const [id, howMany] of perStatus) {
      const top = await topRankInColumn(
        tx,
        ctx.workspace.id,
        input.projectId,
        id,
      );
      // `top` is already one step above the current first task.
      nextRank.set(id, top - (howMany - 1) * RANK_STEP);
    }

    const created: Task[] = [];
    for (const item of input.items) {
      const statusId = item.statusId ?? input.statusId;
      const rank = nextRank.get(statusId)!;
      nextRank.set(statusId, rank + RANK_STEP);

      const [row] = await tx
        .insert(task)
        .values({
          workspaceId: ctx.workspace.id,
          projectId: input.projectId,
          statusId,
          boardId,
          title: item.title,
          description: item.description ?? null,
          taskTypeId: item.taskTypeId ?? null,
          assigneeId: item.assigneeId ?? null,
          deadline: item.deadline ?? null,
          rank,
          createdBy: ctx.user.id,
        })
        .returning();

      await linkEmbeddedAttachments(tx, {
        workspaceId: ctx.workspace.id,
        taskId: row.id,
        projectId: row.projectId,
        doc: row.description,
      });
      created.push(row);
    }
    return created;
  });
}

export type UpdateTaskInput = {
  taskId: string;
  title?: string;
  description?: RichTextDoc | null;
  taskTypeId?: string | null;
  assigneeId?: string | null;
  deadline?: Date | null;
  statusId?: string;
  /** Move the task to another board of the same project. */
  boardId?: string;
};

export async function updateTask(
  ctx: MembershipContext,
  input: UpdateTaskInput,
): Promise<Task> {
  return withTenant(tenantScope(ctx), async (tx) => {
    const [existing] = await tx
      .select()
      .from(task)
      .where(
        and(eq(task.id, input.taskId), eq(task.workspaceId, ctx.workspace.id)),
      )
      .limit(1);

    if (!existing) throw new Error("Task not found");

    let statusId = existing.statusId;
    let rank = existing.rank;

    if (input.statusId && input.statusId !== existing.statusId) {
      await assertStatusInProject(
        tx,
        ctx.workspace.id,
        existing.projectId,
        input.statusId,
      );
      statusId = input.statusId;
      rank = await topRankInColumn(
        tx,
        ctx.workspace.id,
        existing.projectId,
        input.statusId,
      );
    }

    let boardId = existing.boardId;
    if (input.boardId && input.boardId !== existing.boardId) {
      await assertBoardInProject(
        tx,
        ctx.workspace.id,
        existing.projectId,
        input.boardId,
      );
      boardId = input.boardId;
    }

    const [updated] = await tx
      .update(task)
      .set({
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.taskTypeId !== undefined
          ? { taskTypeId: input.taskTypeId }
          : {}),
        ...(input.assigneeId !== undefined
          ? { assigneeId: input.assigneeId }
          : {}),
        ...(input.deadline !== undefined ? { deadline: input.deadline } : {}),
        statusId,
        boardId,
        rank,
        updatedAt: new Date(),
      })
      .where(eq(task.id, input.taskId))
      .returning();

    if (input.description !== undefined) {
      await linkEmbeddedAttachments(tx, {
        workspaceId: ctx.workspace.id,
        taskId: updated.id,
        projectId: updated.projectId,
        doc: updated.description,
      });
    }

    return updated;
  });
}

export type MoveTaskInput = {
  taskId: string;
  statusId: string;
  /** The task that should immediately precede the moved task. */
  beforeTaskId?: string | null;
  /** The task that should immediately follow the moved task. */
  afterTaskId?: string | null;
};

export async function moveTask(
  ctx: MembershipContext,
  input: MoveTaskInput,
): Promise<Task> {
  return withTenant(tenantScope(ctx), async (tx) => {
    const [existing] = await tx
      .select()
      .from(task)
      .where(
        and(eq(task.id, input.taskId), eq(task.workspaceId, ctx.workspace.id)),
      )
      .limit(1);

    if (!existing) throw new Error("Task not found");

    await assertStatusInProject(
      tx,
      ctx.workspace.id,
      existing.projectId,
      input.statusId,
    );

    const siblings = await tx
      .select({ id: task.id, rank: task.rank })
      .from(task)
      .where(
        and(
          eq(task.workspaceId, ctx.workspace.id),
          eq(task.projectId, existing.projectId),
          eq(task.statusId, input.statusId),
          isNull(task.deletedAt),
          sql`${task.id} <> ${input.taskId}`,
        ),
      )
      .orderBy(asc(task.rank));

    let beforeRank: number | null = null;
    let afterRank: number | null = null;

    if (input.beforeTaskId) {
      beforeRank =
        siblings.find((s) => s.id === input.beforeTaskId)?.rank ?? null;
    } else if (input.afterTaskId) {
      const index = siblings.findIndex((s) => s.id === input.afterTaskId);
      beforeRank = index > 0 ? siblings[index - 1].rank : null;
    }

    if (input.afterTaskId) {
      afterRank =
        siblings.find((s) => s.id === input.afterTaskId)?.rank ?? null;
    } else if (input.beforeTaskId) {
      const index = siblings.findIndex((s) => s.id === input.beforeTaskId);
      afterRank =
        index >= 0 && index < siblings.length - 1
          ? siblings[index + 1].rank
          : null;
    }

    if (beforeRank === null && afterRank === null && siblings.length > 0) {
      // Placed at the very end of a non-empty column.
      beforeRank = siblings[siblings.length - 1].rank;
    }

    if (
      beforeRank !== null &&
      afterRank !== null &&
      afterRank - beforeRank < 1e-6
    ) {
      const ranks = ranksByPosition(siblings.map((s) => s.id));
      for (const [id, rank] of ranks) {
        await tx.update(task).set({ rank }).where(eq(task.id, id));
      }
      beforeRank =
        input.beforeTaskId !== null && input.beforeTaskId !== undefined
          ? (ranks.get(input.beforeTaskId) ?? beforeRank)
          : beforeRank;
      afterRank =
        input.afterTaskId !== null && input.afterTaskId !== undefined
          ? (ranks.get(input.afterTaskId) ?? afterRank)
          : afterRank;
    }

    const rank = rankBetween(beforeRank, afterRank);

    const [updated] = await tx
      .update(task)
      .set({ statusId: input.statusId, rank, updatedAt: new Date() })
      .where(eq(task.id, input.taskId))
      .returning();

    return updated;
  });
}

export async function deleteTask(
  ctx: MembershipContext,
  taskId: string,
): Promise<void> {
  await withTenant(tenantScope(ctx), (tx) =>
    tx
      .update(task)
      .set({ deletedAt: new Date() })
      .where(and(eq(task.id, taskId), eq(task.workspaceId, ctx.workspace.id))),
  );
}

/** The most tasks one bulk move or delete may touch. */
export const MAX_BULK_TASKS = 500;

/**
 * Move several tasks to another board of their project. Their status and
 * order stay as they are (ranks are shared by every board of a project).
 * Tasks of other projects, or already deleted, are skipped.
 */
export async function moveTasksToBoard(
  ctx: MembershipContext,
  input: { taskIds: string[]; boardId: string },
): Promise<{ moved: number }> {
  if (input.taskIds.length === 0) return { moved: 0 };
  if (input.taskIds.length > MAX_BULK_TASKS) {
    throw new UserError(`Pick at most ${MAX_BULK_TASKS} tasks at a time.`);
  }
  return withTenant(tenantScope(ctx), async (tx) => {
    const [target] = await tx
      .select({ id: board.id, projectId: board.projectId })
      .from(board)
      .where(
        and(
          eq(board.id, input.boardId),
          eq(board.workspaceId, ctx.workspace.id),
        ),
      )
      .limit(1);
    if (!target) throw new UserError("That board no longer exists.");

    const moved = await tx
      .update(task)
      .set({ boardId: target.id, updatedAt: new Date() })
      .where(
        and(
          eq(task.workspaceId, ctx.workspace.id),
          eq(task.projectId, target.projectId),
          inArray(task.id, input.taskIds),
          isNull(task.deletedAt),
        ),
      )
      .returning({ id: task.id });
    return { moved: moved.length };
  });
}

/** Delete several tasks at once: the same soft delete as `deleteTask`. */
export async function deleteTasks(
  ctx: MembershipContext,
  taskIds: string[],
): Promise<{ deleted: number }> {
  if (taskIds.length === 0) return { deleted: 0 };
  if (taskIds.length > MAX_BULK_TASKS) {
    throw new UserError(`Pick at most ${MAX_BULK_TASKS} tasks at a time.`);
  }
  return withTenant(tenantScope(ctx), async (tx) => {
    const deleted = await tx
      .update(task)
      .set({ deletedAt: new Date() })
      .where(
        and(
          eq(task.workspaceId, ctx.workspace.id),
          inArray(task.id, taskIds),
          isNull(task.deletedAt),
        ),
      )
      .returning({ id: task.id });
    return { deleted: deleted.length };
  });
}

/* ── task detail ──────────────────────────────────────────────────────────── */

export type TaskDetail = {
  task: Task;
  taskType: { id: string; name: string; color: string } | null;
  assignee: {
    id: string;
    name: string;
    email: string;
    image: string | null;
  } | null;
  creator: { id: string; name: string; image: string | null };
  status: { id: string; name: string; color: string; category: string } | null;
  project: { id: string; name: string } | null;
  attachments: {
    id: string;
    filename: string;
    contentType: string;
    sizeBytes: number;
    createdAt: Date;
    uploadedBy: string;
  }[];
  links: {
    id: string;
    linkType: TaskLinkType;
    direction: "outgoing" | "incoming";
    task: { id: string; title: string; statusId: string };
  }[];
};

export async function getTaskDetail(
  ctx: MembershipContext,
  taskId: string,
): Promise<TaskDetail | null> {
  return withTenant(tenantScope(ctx), async (tx) => {
    const rows = await tx
      .select({
        task,
        taskTypeName: taskType.name,
        taskTypeColor: taskType.color,
        taskTypeId: taskType.id,
        assigneeName: user.name,
        assigneeEmail: user.email,
        assigneeImage: user.image,
        assigneeId: user.id,
        creatorId: creator.id,
        creatorName: creator.name,
        creatorImage: creator.image,
        statusName: status.name,
        statusColor: status.color,
        statusCategory: status.category,
        statusId: status.id,
        projectName: project.name,
      })
      .from(task)
      .leftJoin(taskType, eq(taskType.id, task.taskTypeId))
      .leftJoin(user, eq(user.id, task.assigneeId))
      .innerJoin(creator, eq(creator.id, task.createdBy))
      .leftJoin(status, eq(status.id, task.statusId))
      .leftJoin(project, eq(project.id, task.projectId))
      .where(and(eq(task.id, taskId), eq(task.workspaceId, ctx.workspace.id)))
      .limit(1);

    const row = rows[0];
    if (!row || row.task.deletedAt) return null;

    const attachments = await tx
      .select({
        id: attachment.id,
        filename: attachment.filename,
        contentType: attachment.contentType,
        sizeBytes: attachment.sizeBytes,
        createdAt: attachment.createdAt,
        uploadedBy: attachment.uploadedBy,
      })
      .from(attachment)
      .where(
        and(
          eq(attachment.taskId, taskId),
          eq(attachment.workspaceId, ctx.workspace.id),
          eq(attachment.status, "ready"),
          isNull(attachment.deletedAt),
        ),
      )
      .orderBy(desc(attachment.createdAt));

    const sourceTask = alias(task, "source_task");
    const targetTask = alias(task, "target_task");

    const linkRows = await tx
      .select({
        id: taskLink.id,
        linkType: taskLink.linkType,
        sourceTaskId: taskLink.sourceTaskId,
        targetTaskId: taskLink.targetTaskId,
        sourceTitle: sourceTask.title,
        sourceStatusId: sourceTask.statusId,
        targetTitle: targetTask.title,
        targetStatusId: targetTask.statusId,
      })
      .from(taskLink)
      .innerJoin(sourceTask, eq(sourceTask.id, taskLink.sourceTaskId))
      .innerJoin(targetTask, eq(targetTask.id, taskLink.targetTaskId))
      .where(
        and(
          eq(taskLink.workspaceId, ctx.workspace.id),
          or(
            eq(taskLink.sourceTaskId, taskId),
            eq(taskLink.targetTaskId, taskId),
          ),
        ),
      );

    const links = linkRows.map((link) => {
      const outgoing = link.sourceTaskId === taskId;
      return {
        id: link.id,
        linkType: link.linkType,
        direction: outgoing ? ("outgoing" as const) : ("incoming" as const),
        task: {
          id: outgoing ? link.targetTaskId : link.sourceTaskId,
          title: outgoing ? link.targetTitle : link.sourceTitle,
          statusId: outgoing ? link.targetStatusId : link.sourceStatusId,
        },
      };
    });

    return {
      task: row.task,
      taskType: row.taskTypeId
        ? {
            id: row.taskTypeId,
            name: row.taskTypeName ?? "",
            color: row.taskTypeColor ?? "#64748b",
          }
        : null,
      assignee: row.assigneeId
        ? {
            id: row.assigneeId,
            name: row.assigneeName ?? "",
            email: row.assigneeEmail ?? "",
            image: row.assigneeImage,
          }
        : null,
      creator: {
        id: row.creatorId,
        name: row.creatorName,
        image: row.creatorImage,
      },
      status: row.statusId
        ? {
            id: row.statusId,
            name: row.statusName ?? "",
            color: row.statusColor ?? "#64748b",
            category: row.statusCategory ?? "todo",
          }
        : null,
      project: row.task.projectId
        ? { id: row.task.projectId, name: row.projectName ?? "" }
        : null,
      attachments,
      links,
    };
  });
}

export type TaskSearchResult = {
  id: string;
  title: string;
  projectId: string;
  projectName: string;
  statusName: string;
};

/**
 * Title search across the workspace. Used by the task-link picker (which
 * excludes the open task) and by the command palette.
 */
export async function searchTasks(
  ctx: MembershipContext,
  term: string,
  excludeTaskId?: string,
  limit = 20,
): Promise<TaskSearchResult[]> {
  // `%`/`_` are LIKE wildcards; backslash is the escape character.
  const pattern = "%" + term.replace(/[\\%_]/g, "") + "%";
  return withTenant(tenantScope(ctx), (tx) =>
    tx
      .select({
        id: task.id,
        title: task.title,
        projectId: task.projectId,
        projectName: project.name,
        statusName: status.name,
      })
      .from(task)
      .innerJoin(project, eq(project.id, task.projectId))
      .innerJoin(status, eq(status.id, task.statusId))
      .where(
        and(
          eq(task.workspaceId, ctx.workspace.id),
          isNull(task.deletedAt),
          isNull(project.archivedAt),
          excludeTaskId ? sql`${task.id} <> ${excludeTaskId}` : undefined,
          term ? sql`${task.title} ilike ${pattern}` : undefined,
        ),
      )
      .orderBy(desc(task.updatedAt))
      .limit(limit),
  );
}

/* ── task links ───────────────────────────────────────────────────────────── */

export async function createTaskLink(
  ctx: MembershipContext,
  input: {
    sourceTaskId: string;
    targetTaskId: string;
    linkType: TaskLinkType;
  },
): Promise<void> {
  if (input.sourceTaskId === input.targetTaskId) {
    throw new Error("A task cannot link to itself.");
  }

  await withTenant(tenantScope(ctx), async (tx) => {
    const found = await tx
      .select({ id: task.id })
      .from(task)
      .where(
        and(
          eq(task.workspaceId, ctx.workspace.id),
          inArray(task.id, [input.sourceTaskId, input.targetTaskId]),
        ),
      );
    if (found.length !== 2) throw new Error("Task not found in workspace");

    await tx
      .insert(taskLink)
      .values({
        workspaceId: ctx.workspace.id,
        sourceTaskId: input.sourceTaskId,
        targetTaskId: input.targetTaskId,
        linkType: input.linkType,
        createdBy: ctx.user.id,
      })
      .onConflictDoNothing();
  });
}

export async function deleteTaskLink(
  ctx: MembershipContext,
  linkId: string,
): Promise<void> {
  await withTenant(tenantScope(ctx), (tx) =>
    tx
      .delete(taskLink)
      .where(
        and(
          eq(taskLink.id, linkId),
          eq(taskLink.workspaceId, ctx.workspace.id),
        ),
      ),
  );
}

export async function countOverdueTasks(
  ctx: MembershipContext,
): Promise<number> {
  const rows = await withTenant(tenantScope(ctx), (tx) =>
    tx
      .select({ total: sql<number>`count(*)` })
      .from(task)
      .innerJoin(status, eq(status.id, task.statusId))
      .where(
        and(
          eq(task.workspaceId, ctx.workspace.id),
          isNull(task.deletedAt),
          isNotNull(task.deadline),
          sql`${task.deadline} < now()`,
          sql`${status.category} <> 'done'`,
        ),
      ),
  );
  return Number(rows[0]?.total ?? 0);
}
