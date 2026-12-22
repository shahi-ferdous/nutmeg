import "server-only";
import { and, asc, eq } from "drizzle-orm";
import type { MembershipContext } from "@/server/auth-guard";
import { tenantScope, withTenant } from "@/server/db/tenant";
import { taskType, type TaskType } from "@/server/db/schema";

export async function listTaskTypes(
  ctx: MembershipContext,
): Promise<TaskType[]> {
  return withTenant(tenantScope(ctx), (tx) =>
    tx
      .select()
      .from(taskType)
      .where(eq(taskType.workspaceId, ctx.workspace.id))
      .orderBy(asc(taskType.createdAt)),
  );
}

export async function createTaskType(
  ctx: MembershipContext,
  input: { name: string; color: string },
): Promise<TaskType> {
  const [created] = await withTenant(tenantScope(ctx), (tx) =>
    tx
      .insert(taskType)
      .values({
        workspaceId: ctx.workspace.id,
        name: input.name,
        color: input.color,
      })
      .returning(),
  );
  return created;
}

export async function updateTaskType(
  ctx: MembershipContext,
  input: { taskTypeId: string; name?: string; color?: string },
): Promise<void> {
  await withTenant(tenantScope(ctx), (tx) =>
    tx
      .update(taskType)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.color !== undefined ? { color: input.color } : {}),
      })
      .where(
        and(
          eq(taskType.id, input.taskTypeId),
          eq(taskType.workspaceId, ctx.workspace.id),
        ),
      ),
  );
}

/** Deleting a task type detaches it from tasks rather than removing them. */
export async function deleteTaskType(
  ctx: MembershipContext,
  taskTypeId: string,
): Promise<void> {
  await withTenant(tenantScope(ctx), (tx) =>
    tx
      .delete(taskType)
      .where(
        and(
          eq(taskType.id, taskTypeId),
          eq(taskType.workspaceId, ctx.workspace.id),
        ),
      ),
  );
}
