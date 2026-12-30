import "server-only";
import { DEFAULT_WORKSPACE_STORAGE_BYTES } from "@/server/storage/limits";
import { asc, eq } from "drizzle-orm";
import { slugify } from "@/lib/slug";
import type { Transaction } from "@/server/db";
import {
  board,
  project,
  status,
  taskType,
  workspace,
  workspaceMember,
  type Workspace,
  type WorkspaceRole,
  type WorkspaceStatus,
} from "@/server/db/schema";
import { withTenant, withUser } from "@/server/db/tenant";

const DEFAULT_TASK_TYPES = [
  { name: "Task", color: "#64748b" },
  { name: "Bug", color: "#ef4444" },
  { name: "Feature", color: "#8b5cf6" },
  { name: "Chore", color: "#0ea5e9" },
];

const DEFAULT_STATUSES = [
  { name: "To Do", category: "todo" as const, color: "#94a3b8" },
  { name: "In Progress", category: "in_progress" as const, color: "#3b82f6" },
  { name: "In Review", category: "in_progress" as const, color: "#f59e0b" },
  { name: "Done", category: "done" as const, color: "#22c55e" },
];

/**
 * Detect a unique-constraint violation.
 *
 * Drizzle wraps driver errors, so the Postgres error code lives on `cause`
 * rather than on the thrown error itself.
 */
function isUniqueViolation(error: unknown, constraint?: string): boolean {
  const candidates = [error, (error as { cause?: unknown })?.cause];

  for (const candidate of candidates) {
    if ((candidate as { code?: string })?.code !== "23505") continue;
    if (!constraint) return true;
    if (
      (candidate as { constraint_name?: string }).constraint_name === constraint
    ) {
      return true;
    }
  }
  return false;
}

/** Seed the standard task types for a new workspace. */
export async function createDefaultTaskTypes(
  tx: Transaction,
  workspaceId: string,
): Promise<void> {
  await tx
    .insert(taskType)
    .values(DEFAULT_TASK_TYPES.map((t) => ({ ...t, workspaceId })));
}

/** Create a project together with its default board columns. */
export async function createProjectWithStatuses(
  tx: Transaction,
  input: {
    workspaceId: string;
    userId: string;
    name: string;
    description?: string | null;
    sortOrder?: number;
  },
): Promise<string> {
  const [created] = await tx
    .insert(project)
    .values({
      workspaceId: input.workspaceId,
      name: input.name,
      description: input.description ?? null,
      sortOrder: input.sortOrder ?? 0,
      createdBy: input.userId,
    })
    .returning({ id: project.id });

  // Every project starts with one board; more can be added for modules.
  await tx.insert(board).values({
    workspaceId: input.workspaceId,
    projectId: created.id,
    name: "General",
    createdBy: input.userId,
  });

  await tx.insert(status).values(
    DEFAULT_STATUSES.map((s, index) => ({
      workspaceId: input.workspaceId,
      projectId: created.id,
      name: s.name,
      category: s.category,
      color: s.color,
      sortOrder: index,
      isDefault: index === 0,
    })),
  );

  return created.id;
}

export type CreateWorkspaceInput = {
  userId: string;
  name: string;
};

/**
 * Create a workspace with the acting user as admin, plus starter content.
 *
 * The workspace id is generated up-front so the whole provision can run inside
 * one tenant-scoped transaction (RLS requires `app.workspace_id` to be set
 * before child rows can be inserted).
 */
export async function createWorkspace({
  userId,
  name,
}: CreateWorkspaceInput): Promise<Workspace> {
  const base = slugify(name);

  for (let attempt = 0; attempt < 25; attempt++) {
    const slug = attempt === 0 ? base : `${base}-${attempt + 1}`;
    const workspaceId = crypto.randomUUID();

    try {
      return await withTenant({ workspaceId, userId }, async (tx) => {
        const [created] = await tx
          .insert(workspace)
          .values({
            id: workspaceId,
            name,
            slug,
            ownerId: userId,
            storageLimitBytes: DEFAULT_WORKSPACE_STORAGE_BYTES,
          })
          .returning();

        await tx.insert(workspaceMember).values({
          workspaceId,
          userId,
          role: "admin",
        });

        await createDefaultTaskTypes(tx, workspaceId);
        await createProjectWithStatuses(tx, {
          workspaceId,
          userId,
          name: "Getting Started",
        });

        return created;
      });
    } catch (error) {
      if (isUniqueViolation(error)) continue;
      throw error;
    }
  }

  throw new Error("Could not allocate a unique workspace slug");
}

/**
 * Who may start a new workspace: anyone with no workspace yet (a fresh
 * sign-up), or an admin of at least one. A person who has only ever been
 * invited as a member joins the team they were invited to and can't create
 * their own.
 */
export function canCreateWorkspaceFrom(
  workspaces: { role: WorkspaceRole }[],
): boolean {
  return workspaces.length === 0 || workspaces.some((w) => w.role === "admin");
}

export async function canCreateWorkspace(userId: string): Promise<boolean> {
  return canCreateWorkspaceFrom(await listWorkspacesForUser(userId));
}

export type WorkspaceSummary = {
  id: string;
  name: string;
  slug: string;
  role: WorkspaceRole;
  status: WorkspaceStatus;
  createdAt: Date;
};

export async function listWorkspacesForUser(
  userId: string,
): Promise<WorkspaceSummary[]> {
  return withUser(userId, (tx) =>
    tx
      .select({
        id: workspace.id,
        name: workspace.name,
        slug: workspace.slug,
        role: workspaceMember.role,
        status: workspace.status,
        createdAt: workspace.createdAt,
      })
      .from(workspaceMember)
      .innerJoin(workspace, eq(workspace.id, workspaceMember.workspaceId))
      .where(eq(workspaceMember.userId, userId))
      .orderBy(asc(workspace.createdAt)),
  );
}

export async function getWorkspaceBySlug(
  userId: string,
  slug: string,
): Promise<Workspace | null> {
  const rows = await withUser(userId, (tx) =>
    tx.select().from(workspace).where(eq(workspace.slug, slug)).limit(1),
  );
  return rows[0] ?? null;
}
