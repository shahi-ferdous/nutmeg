"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { RichTextDoc } from "@/lib/richtext";
import { isRichTextDoc } from "@/lib/richtext";
import { fail, ok, runAction, type ActionResult } from "@/lib/result";
import {
  createTasksBatchSchema,
  createTaskLinkSchema,
  createTaskSchema,
  deleteTaskLinkSchema,
  moveTaskSchema,
  updateTaskSchema,
} from "@/lib/validators";
import { requireMembership } from "@/server/auth-guard";
import type { Task } from "@/server/db/schema";
import { rateLimit } from "@/server/rate-limit";
import {
  createTask,
  createTasks,
  createTaskLink,
  deleteTask,
  deleteTaskLink,
  deleteTasks,
  getTaskDetail,
  MAX_BULK_TASKS,
  moveTask,
  moveTasksToBoard,
  searchTasks,
  updateTask,
  type TaskDetail,
  type TaskSearchResult,
} from "@/server/services/tasks";

function toDoc(value: unknown): RichTextDoc | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return isRichTextDoc(value) ? value : null;
}

export async function createTaskAction(input: {
  slug: string;
  projectId: string;
  statusId: string;
  boardId?: string | null;
  title: string;
  description?: unknown;
  taskTypeId?: string | null;
  assigneeId?: string | null;
  deadline?: string | null;
}): Promise<ActionResult<Task>> {
  return runAction(async () => {
    const parsed = createTaskSchema.parse(input);
    const ctx = await requireMembership(input.slug);
    const created = await createTask(ctx, {
      projectId: parsed.projectId,
      statusId: parsed.statusId,
      boardId: parsed.boardId ?? null,
      title: parsed.title,
      description: toDoc(input.description) ?? null,
      taskTypeId: parsed.taskTypeId ?? null,
      assigneeId: parsed.assigneeId ?? null,
      deadline: parsed.deadline ?? null,
    });
    revalidatePath(`/w/${input.slug}`, "layout");
    return ok(created);
  });
}

export async function updateTaskAction(input: {
  slug: string;
  taskId: string;
  title?: string;
  description?: unknown;
  taskTypeId?: string | null;
  assigneeId?: string | null;
  deadline?: string | null;
  statusId?: string;
  boardId?: string;
}): Promise<ActionResult<Task>> {
  return runAction(async () => {
    const parsed = updateTaskSchema.parse(input);
    const ctx = await requireMembership(input.slug);
    const updated = await updateTask(ctx, {
      taskId: parsed.taskId,
      title: input.title !== undefined ? parsed.title : undefined,
      description: toDoc(input.description),
      taskTypeId: input.taskTypeId,
      assigneeId: input.assigneeId,
      deadline:
        input.deadline === undefined ? undefined : (parsed.deadline ?? null),
      statusId: input.statusId,
      boardId: parsed.boardId,
    });
    revalidatePath(`/w/${input.slug}`, "layout");
    return ok(updated);
  });
}

export async function moveTaskAction(input: {
  slug: string;
  taskId: string;
  statusId: string;
  beforeTaskId?: string | null;
  afterTaskId?: string | null;
}): Promise<ActionResult<Task>> {
  return runAction(async () => {
    const parsed = moveTaskSchema.parse(input);
    const ctx = await requireMembership(input.slug);
    const moved = await moveTask(ctx, {
      taskId: parsed.taskId,
      statusId: parsed.statusId,
      beforeTaskId: parsed.beforeTaskId ?? null,
      afterTaskId: parsed.afterTaskId ?? null,
    });
    return ok(moved);
  });
}

export async function deleteTaskAction(input: {
  slug: string;
  taskId: string;
}): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await requireMembership(input.slug);
    await deleteTask(ctx, input.taskId);
    revalidatePath(`/w/${input.slug}`, "layout");
    return ok();
  });
}

const bulkTaskIdsSchema = z
  .array(z.uuid())
  .min(1, "Pick at least one task.")
  .max(MAX_BULK_TASKS, `Pick at most ${MAX_BULK_TASKS} tasks at a time.`);

export async function moveTasksToBoardAction(input: {
  slug: string;
  taskIds: string[];
  boardId: string;
}): Promise<ActionResult<{ moved: number }>> {
  return runAction(async () => {
    const taskIds = bulkTaskIdsSchema.parse(input.taskIds);
    const boardId = z.uuid().parse(input.boardId);
    const ctx = await requireMembership(input.slug);
    const result = await moveTasksToBoard(ctx, { taskIds, boardId });
    revalidatePath(`/w/${input.slug}`, "layout");
    return ok(result);
  });
}

export async function deleteTasksAction(input: {
  slug: string;
  taskIds: string[];
}): Promise<ActionResult<{ deleted: number }>> {
  return runAction(async () => {
    const taskIds = bulkTaskIdsSchema.parse(input.taskIds);
    const ctx = await requireMembership(input.slug);
    const result = await deleteTasks(ctx, taskIds);
    revalidatePath(`/w/${input.slug}`, "layout");
    return ok(result);
  });
}

/* ── links ────────────────────────────────────────────────────────────────── */

export async function createTaskLinkAction(input: {
  slug: string;
  sourceTaskId: string;
  targetTaskId: string;
  linkType: "related" | "blocks" | "duplicates";
}): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const parsed = createTaskLinkSchema.parse(input);
    const ctx = await requireMembership(input.slug);
    await createTaskLink(ctx, parsed);
    revalidatePath(`/w/${input.slug}`, "layout");
    return ok();
  });
}

export async function deleteTaskLinkAction(input: {
  slug: string;
  linkId: string;
}): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const parsed = deleteTaskLinkSchema.parse(input);
    const ctx = await requireMembership(input.slug);
    await deleteTaskLink(ctx, parsed.linkId);
    revalidatePath(`/w/${input.slug}`, "layout");
    return ok();
  });
}

export async function getTaskDetailAction(input: {
  slug: string;
  taskId: string;
}): Promise<ActionResult<TaskDetail>> {
  return runAction(async () => {
    const parsed = updateTaskSchema.pick({ taskId: true }).parse({
      taskId: input.taskId,
    });
    const ctx = await requireMembership(input.slug);
    const detail = await getTaskDetail(ctx, parsed.taskId);
    if (!detail) return fail("Task not found");
    return ok(detail);
  });
}

export async function searchTasksAction(input: {
  slug: string;
  term: string;
  excludeTaskId: string;
}): Promise<ActionResult<TaskSearchResult[]>> {
  return runAction(async () => {
    const ctx = await requireMembership(input.slug);
    const results = await searchTasks(
      ctx,
      input.term.trim().slice(0, 80),
      input.excludeTaskId,
    );
    return ok(results);
  });
}

/** Workspace-wide title search for the command palette. */
export async function searchWorkspaceTasksAction(input: {
  slug: string;
  term: string;
}): Promise<ActionResult<TaskSearchResult[]>> {
  return runAction(async () => {
    const ctx = await requireMembership(input.slug);
    const term = input.term.trim().slice(0, 80);
    if (term.length < 2) return ok([]);
    return ok(await searchTasks(ctx, term, undefined, 8));
  });
}

/** Creates up to 200 tasks in one project at once (Quick Capture, imports). */
export async function createTasksBatchAction(input: {
  slug: string;
  projectId: string;
  statusId: string;
  boardId?: string | null;
  items: {
    title: string;
    description?: unknown;
    taskTypeId?: string | null;
    assigneeId?: string | null;
    deadline?: string | null;
    statusId?: string | null;
  }[];
}): Promise<ActionResult<{ id: string; title: string }[]>> {
  return runAction(async () => {
    const parsed = createTasksBatchSchema.parse(input);
    const ctx = await requireMembership(input.slug);
    if (!rateLimit(`batch-create:${ctx.user.id}`, 20, 60_000)) {
      return fail("Too many imports. Please wait a minute.");
    }
    const created = await createTasks(ctx, {
      projectId: parsed.projectId,
      statusId: parsed.statusId,
      boardId: parsed.boardId ?? null,
      items: parsed.items.map((item) => ({
        title: item.title,
        description: toDoc(item.description) ?? null,
        taskTypeId: item.taskTypeId ?? null,
        assigneeId: item.assigneeId ?? null,
        deadline: item.deadline ?? null,
        statusId: item.statusId ?? null,
      })),
    });
    revalidatePath(`/w/${input.slug}`, "layout");
    return ok(created.map((t) => ({ id: t.id, title: t.title })));
  });
}
