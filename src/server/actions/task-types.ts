"use server";

import { revalidatePath } from "next/cache";
import { ok, runAction, type ActionResult } from "@/lib/result";
import { createTaskTypeSchema, updateTaskTypeSchema } from "@/lib/validators";
import { requireMembership } from "@/server/auth-guard";
import {
  createTaskType,
  deleteTaskType,
  updateTaskType,
} from "@/server/services/task-types";
import type { TaskType } from "@/server/db/schema";

export async function createTaskTypeAction(input: {
  slug: string;
  name: string;
  color: string;
}): Promise<ActionResult<TaskType>> {
  return runAction(async () => {
    const parsed = createTaskTypeSchema.parse(input);
    const ctx = await requireMembership(input.slug, "admin");
    const created = await createTaskType(ctx, parsed);
    revalidatePath(`/w/${input.slug}`, "layout");
    return ok(created);
  });
}

export async function updateTaskTypeAction(input: {
  slug: string;
  taskTypeId: string;
  name: string;
  color: string;
}): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const parsed = updateTaskTypeSchema.parse(input);
    const ctx = await requireMembership(input.slug, "admin");
    await updateTaskType(ctx, {
      taskTypeId: parsed.taskTypeId,
      name: parsed.name,
      color: parsed.color,
    });
    revalidatePath(`/w/${input.slug}`, "layout");
    return ok();
  });
}

export async function deleteTaskTypeAction(input: {
  slug: string;
  taskTypeId: string;
}): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await requireMembership(input.slug, "admin");
    await deleteTaskType(ctx, input.taskTypeId);
    revalidatePath(`/w/${input.slug}`, "layout");
    return ok();
  });
}
