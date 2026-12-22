import "server-only";
import { and, asc, count, eq, inArray, isNull, max } from "drizzle-orm";
import type { MembershipContext } from "@/server/auth-guard";
import type { Transaction } from "@/server/db";
import { tenantScope, withTenant } from "@/server/db/tenant";
import {
  attachment,
  project,
  status,
  task,
  taskLink,
  type Project,
  type Status,
  type StatusCategory,
} from "@/server/db/schema";
import { createProjectWithStatuses } from "./workspaces";

export type ProjectSummary = Project & { openTaskCount: number };

export async function listProjects(
  ctx: MembershipContext,
  options: { includeArchived?: boolean } = {},
): Promise<ProjectSummary[]> {
  return withTenant(tenantScope(ctx), async (tx) => {
    const projects = await tx
      .select()
      .from(project)
      .where(
        and(
          eq(project.workspaceId, ctx.workspace.id),
          options.includeArchived ? undefined : isNull(project.archivedAt),
        ),
      )
      .orderBy(asc(project.sortOrder), asc(project.createdAt));

    if (projects.length === 0) return [];

    const counts = await tx
      .select({ projectId: task.projectId, total: count() })
      .from(task)
      .where(
        and(
          eq(task.workspaceId, ctx.workspace.id),
          isNull(task.deletedAt),
          inArray(
            task.projectId,
            projects.map((p) => p.id),
          ),
        ),
      )
      .groupBy(task.projectId);

    const countByProject = new Map(
      counts.map((row) => [row.projectId, Number(row.total)]),
    );

    return projects.map((p) => ({
      ...p,
      openTaskCount: countByProject.get(p.id) ?? 0,
    }));
  });
}

export async function getProject(
  ctx: MembershipContext,
  projectId: string,
): Promise<Project | null> {
  const rows = await withTenant(tenantScope(ctx), (tx) =>
    tx
      .select()
      .from(project)
      .where(
        and(
          eq(project.id, projectId),
          eq(project.workspaceId, ctx.workspace.id),
        ),
      )
      .limit(1),
  );
  return rows[0] ?? null;
}

export async function createProject(
  ctx: MembershipContext,
  input: { name: string; description?: string | null },
): Promise<Project> {
  return withTenant(tenantScope(ctx), async (tx) => {
    const [{ value }] = await tx
      .select({ value: max(project.sortOrder) })
      .from(project)
      .where(eq(project.workspaceId, ctx.workspace.id));

    const nextOrder = (value ?? 0) + 1;

    const projectId = await createProjectWithStatuses(tx, {
      workspaceId: ctx.workspace.id,
      userId: ctx.user.id,
      name: input.name,
      description: input.description ?? null,
      sortOrder: nextOrder,
    });

    const [created] = await tx
      .select()
      .from(project)
      .where(eq(project.id, projectId));
    return created;
  });
}

export async function updateProject(
  ctx: MembershipContext,
  input: {
    projectId: string;
    name?: string;
    description?: string | null;
    archived?: boolean;
  },
): Promise<void> {
  await withTenant(tenantScope(ctx), (tx) =>
    tx
      .update(project)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.archived !== undefined
          ? { archivedAt: input.archived ? new Date() : null }
          : {}),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(project.id, input.projectId),
          eq(project.workspaceId, ctx.workspace.id),
        ),
      ),
  );
}

/**
 * Delete a project and everything under it.
 *
 * Tasks are removed first so the `task.status_id` restrict constraint never
 * blocks the cascade, then statuses, then the project itself.
 */
export async function deleteProject(
  ctx: MembershipContext,
  projectId: string,
): Promise<void> {
  await withTenant(tenantScope(ctx), async (tx) => {
    const projectTasks = await tx
      .select({ id: task.id })
      .from(task)
      .where(
        and(
          eq(task.projectId, projectId),
          eq(task.workspaceId, ctx.workspace.id),
        ),
      );

    if (projectTasks.length > 0) {
      const taskIds = projectTasks.map((t) => t.id);
      await tx.delete(taskLink).where(inArray(taskLink.sourceTaskId, taskIds));
      await tx.delete(taskLink).where(inArray(taskLink.targetTaskId, taskIds));
      await tx
        .update(attachment)
        .set({ taskId: null })
        .where(inArray(attachment.taskId, taskIds));
      await tx.delete(task).where(inArray(task.id, taskIds));
    }

    await tx
      .update(project)
      .set({ updatedAt: new Date() })
      .where(eq(project.id, projectId));
    await tx
      .delete(status)
      .where(
        and(
          eq(status.projectId, projectId),
          eq(status.workspaceId, ctx.workspace.id),
        ),
      );
    await tx
      .delete(project)
      .where(
        and(
          eq(project.id, projectId),
          eq(project.workspaceId, ctx.workspace.id),
        ),
      );
  });
}

/* ── statuses ─────────────────────────────────────────────────────────────── */

export async function listStatuses(
  ctx: MembershipContext,
  projectId: string,
): Promise<Status[]> {
  return withTenant(tenantScope(ctx), (tx) =>
    tx
      .select()
      .from(status)
      .where(
        and(
          eq(status.projectId, projectId),
          eq(status.workspaceId, ctx.workspace.id),
        ),
      )
      .orderBy(asc(status.sortOrder), asc(status.createdAt)),
  );
}

export async function createStatus(
  ctx: MembershipContext,
  input: {
    projectId: string;
    name: string;
    color: string;
    category: StatusCategory;
  },
): Promise<Status> {
  return withTenant(tenantScope(ctx), async (tx) => {
    const [{ value }] = await tx
      .select({ value: max(status.sortOrder) })
      .from(status)
      .where(eq(status.projectId, input.projectId));

    const [created] = await tx
      .insert(status)
      .values({
        workspaceId: ctx.workspace.id,
        projectId: input.projectId,
        name: input.name,
        color: input.color,
        category: input.category,
        sortOrder: (value ?? -1) + 1,
      })
      .returning();

    return created;
  });
}

export async function updateStatus(
  ctx: MembershipContext,
  input: {
    statusId: string;
    name?: string;
    color?: string;
    category?: StatusCategory;
  },
): Promise<void> {
  await withTenant(tenantScope(ctx), (tx) =>
    tx
      .update(status)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.color !== undefined ? { color: input.color } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
      })
      .where(
        and(
          eq(status.id, input.statusId),
          eq(status.workspaceId, ctx.workspace.id),
        ),
      ),
  );
}

/**
 * Delete a status. Any tasks in it are moved to the first remaining status, so
 * work is never silently destroyed.
 */
export async function deleteStatus(
  ctx: MembershipContext,
  statusId: string,
): Promise<{ movedTasks: number }> {
  return withTenant(tenantScope(ctx), async (tx) => {
    const [target] = await tx
      .select()
      .from(status)
      .where(
        and(eq(status.id, statusId), eq(status.workspaceId, ctx.workspace.id)),
      )
      .limit(1);

    if (!target) return { movedTasks: 0 };

    const siblings = await tx
      .select()
      .from(status)
      .where(
        and(
          eq(status.projectId, target.projectId),
          eq(status.workspaceId, ctx.workspace.id),
        ),
      )
      .orderBy(asc(status.sortOrder));

    const fallback = siblings.find((s) => s.id !== statusId);
    if (!fallback) {
      throw new Error("A project must keep at least one status.");
    }

    const moved = await tx
      .update(task)
      .set({ statusId: fallback.id, updatedAt: new Date() })
      .where(
        and(
          eq(task.statusId, statusId),
          eq(task.workspaceId, ctx.workspace.id),
        ),
      )
      .returning({ id: task.id });

    await tx
      .delete(status)
      .where(
        and(eq(status.id, statusId), eq(status.workspaceId, ctx.workspace.id)),
      );

    return { movedTasks: moved.length };
  });
}

export async function reorderStatuses(
  ctx: MembershipContext,
  input: { projectId: string; statusIds: string[] },
): Promise<void> {
  await withTenant(tenantScope(ctx), async (tx) => {
    const existing = await tx
      .select({ id: status.id })
      .from(status)
      .where(
        and(
          eq(status.projectId, input.projectId),
          eq(status.workspaceId, ctx.workspace.id),
        ),
      );

    const known = new Set(existing.map((s) => s.id));
    if (
      input.statusIds.length !== known.size ||
      !input.statusIds.every((id) => known.has(id))
    ) {
      throw new Error("Status list does not match the project.");
    }

    for (const [index, statusId] of input.statusIds.entries()) {
      await tx
        .update(status)
        .set({ sortOrder: index })
        .where(eq(status.id, statusId));
    }
  });
}

export async function assertProjectInWorkspace(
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

/** Every status in the workspace, for cross-project views like My Tasks. */
export async function listWorkspaceStatuses(
  ctx: MembershipContext,
): Promise<Status[]> {
  return withTenant(tenantScope(ctx), (tx) =>
    tx
      .select()
      .from(status)
      .where(eq(status.workspaceId, ctx.workspace.id))
      .orderBy(asc(status.sortOrder)),
  );
}
