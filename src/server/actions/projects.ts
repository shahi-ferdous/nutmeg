"use server";

import { revalidatePath } from "next/cache";
import { ok, runAction, type ActionResult } from "@/lib/result";
import {
  createProjectSchema,
  createStatusSchema,
  reorderStatusesSchema,
  updateProjectSchema,
  updateStatusSchema,
} from "@/lib/validators";
import { requireMembership } from "@/server/auth-guard";
import {
  createProject,
  createStatus,
  deleteProject,
  deleteStatus,
  reorderStatuses,
  updateProject,
  updateStatus,
} from "@/server/services/projects";
import type { Project, Status } from "@/server/db/schema";

export async function createProjectAction(input: {
  slug: string;
  name: string;
  description?: string | null;
}): Promise<ActionResult<Project>> {
  return runAction(async () => {
    const { name, description } = createProjectSchema.parse(input);
    const ctx = await requireMembership(input.slug, "admin");
    const created = await createProject(ctx, { name, description });
    revalidatePath(`/w/${input.slug}`, "layout");
    return ok(created);
  });
}

export async function updateProjectAction(input: {
  slug: string;
  projectId: string;
  name?: string;
  description?: string | null;
  archived?: boolean;
}): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const parsed = updateProjectSchema.parse({
      projectId: input.projectId,
      name: input.name ?? "Untitled",
      description: input.description,
    });
    const ctx = await requireMembership(input.slug, "admin");
    await updateProject(ctx, {
      projectId: parsed.projectId,
      name: input.name !== undefined ? parsed.name : undefined,
      description: input.description,
      archived: input.archived,
    });
    revalidatePath(`/w/${input.slug}`, "layout");
    return ok();
  });
}

export async function deleteProjectAction(input: {
  slug: string;
  projectId: string;
}): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await requireMembership(input.slug, "admin");
    await deleteProject(ctx, input.projectId);
    revalidatePath(`/w/${input.slug}`, "layout");
    return ok();
  });
}

/* ── statuses ─────────────────────────────────────────────────────────────── */

export async function createStatusAction(input: {
  slug: string;
  projectId: string;
  name: string;
  color: string;
  category: "todo" | "in_progress" | "done";
}): Promise<ActionResult<Status>> {
  return runAction(async () => {
    const parsed = createStatusSchema.parse(input);
    const ctx = await requireMembership(input.slug, "admin");
    const created = await createStatus(ctx, {
      projectId: input.projectId,
      ...parsed,
    });
    revalidatePath(`/w/${input.slug}/settings/projects`);
    return ok(created);
  });
}

export async function updateStatusAction(input: {
  slug: string;
  statusId: string;
  name?: string;
  color?: string;
  category?: "todo" | "in_progress" | "done";
}): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const parsed = updateStatusSchema.parse({
      statusId: input.statusId,
      name: input.name ?? "Untitled",
      color: input.color ?? "#64748b",
      category: input.category ?? "todo",
    });
    const ctx = await requireMembership(input.slug, "admin");
    await updateStatus(ctx, {
      statusId: parsed.statusId,
      name: input.name !== undefined ? parsed.name : undefined,
      color: input.color,
      category: input.category,
    });
    revalidatePath(`/w/${input.slug}`, "layout");
    return ok();
  });
}

export async function deleteStatusAction(input: {
  slug: string;
  statusId: string;
}): Promise<ActionResult<{ movedTasks: number }>> {
  return runAction(async () => {
    const ctx = await requireMembership(input.slug, "admin");
    const result = await deleteStatus(ctx, input.statusId);
    revalidatePath(`/w/${input.slug}`, "layout");
    return ok(result);
  });
}

export async function reorderStatusesAction(input: {
  slug: string;
  projectId: string;
  statusIds: string[];
}): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const parsed = reorderStatusesSchema.parse({
      projectId: input.projectId,
      statusIds: input.statusIds,
    });
    const ctx = await requireMembership(input.slug, "admin");
    await reorderStatuses(ctx, parsed);
    revalidatePath(`/w/${input.slug}`, "layout");
    return ok();
  });
}
