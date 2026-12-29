import "server-only";
import { desc, eq, ilike, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  platformAuditLog,
  user,
  workspace,
  workspaceMember,
  type WorkspaceStatus,
} from "@/server/db/schema";
import { withPlatformAdmin } from "@/server/db/tenant";
import { env } from "@/server/env";
import { resolveStorage } from "@/server/storage/config";
import { freeSpaceBytes } from "@/server/storage/local";
import { StorageError } from "@/server/storage/errors";
import {
  deleteObject,
  getObjectHead,
  headObject,
  objectExists,
  putObject,
  storageConfigured,
} from "@/server/storage/r2";

/**
 * Cross-tenant reads for the admin panel.
 *
 * Every function here runs inside `withPlatformAdmin`, which both verifies the
 * caller and raises the RLS flag. The reach of that flag is deliberately
 * narrow: `workspace` and `workspace_member` are readable, and `attachment`,
 * `task`, `project` and friends are not reachable at all — so the panel can
 * report storage usage without ever being able to see a tenant's files.
 *
 * `withPlatformAdmin` rejects a non-admin, so passing an id is not by itself
 * sufficient authorisation.
 */

export type PlatformTotals = {
  workspaces: number;
  members: number;
  suspended: number;
  storageUsedBytes: number;
  storageLimitBytes: number;
};

export async function getPlatformTotals(
  adminUserId: string,
): Promise<PlatformTotals> {
  return withPlatformAdmin(adminUserId, async (tx) => {
    const [row] = await tx
      .select({
        workspaces: sql<number>`count(*)`,
        suspended: sql<number>`count(*) filter (where ${workspace.status} = 'suspended')`,
        storageUsedBytes: sql<number>`coalesce(sum(${workspace.storageUsedBytes}), 0)`,
        storageLimitBytes: sql<number>`coalesce(sum(${workspace.storageLimitBytes}), 0)`,
      })
      .from(workspace);

    const [members] = await tx
      .select({ total: sql<number>`count(*)` })
      .from(workspaceMember);

    return {
      workspaces: Number(row?.workspaces ?? 0),
      suspended: Number(row?.suspended ?? 0),
      storageUsedBytes: Number(row?.storageUsedBytes ?? 0),
      storageLimitBytes: Number(row?.storageLimitBytes ?? 0),
      members: Number(members?.total ?? 0),
    };
  });
}

export type AdminWorkspaceRow = {
  id: string;
  name: string;
  slug: string;
  status: WorkspaceStatus;
  ownerName: string;
  ownerEmail: string;
  memberCount: number;
  storageUsedBytes: number;
  storageReservedBytes: number;
  storageLimitBytes: number;
  createdAt: Date;
  suspendedAt: Date | null;
  suspendedReason: string | null;
};

export type WorkspaceSort = "usage" | "recent" | "members";

const owner = alias(user, "owner");

export async function listWorkspaces(
  adminUserId: string,
  options: {
    search?: string;
    sort?: WorkspaceSort;
    page?: number;
    pageSize?: number;
  } = {},
): Promise<{ rows: AdminWorkspaceRow[]; total: number }> {
  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, options.pageSize ?? 25));
  const term = options.search?.trim();

  return withPlatformAdmin(adminUserId, async (tx) => {
    const where = term
      ? or(
          ilike(workspace.name, `%${term}%`),
          ilike(workspace.slug, `%${term}%`),
          ilike(owner.email, `%${term}%`),
          ilike(owner.name, `%${term}%`),
        )
      : undefined;

    const memberCount = sql<number>`(
      select count(*) from ${workspaceMember} m
      where m.workspace_id = ${workspace.id}
    )`;

    const orderBy =
      options.sort === "recent"
        ? desc(workspace.createdAt)
        : options.sort === "members"
          ? desc(memberCount)
          : desc(workspace.storageUsedBytes);

    const rows = await tx
      .select({
        id: workspace.id,
        name: workspace.name,
        slug: workspace.slug,
        status: workspace.status,
        ownerName: owner.name,
        ownerEmail: owner.email,
        memberCount,
        storageUsedBytes: workspace.storageUsedBytes,
        storageReservedBytes: workspace.storageReservedBytes,
        storageLimitBytes: workspace.storageLimitBytes,
        createdAt: workspace.createdAt,
        suspendedAt: workspace.suspendedAt,
        suspendedReason: workspace.suspendedReason,
      })
      .from(workspace)
      .innerJoin(owner, eq(owner.id, workspace.ownerId))
      .where(where)
      .orderBy(orderBy)
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    const [count] = await tx
      .select({ total: sql<number>`count(*)` })
      .from(workspace)
      .innerJoin(owner, eq(owner.id, workspace.ownerId))
      .where(where);

    return {
      rows: rows.map((row) => ({
        ...row,
        memberCount: Number(row.memberCount),
        storageUsedBytes: Number(row.storageUsedBytes),
        storageReservedBytes: Number(row.storageReservedBytes),
        storageLimitBytes: Number(row.storageLimitBytes),
      })),
      total: Number(count?.total ?? 0),
    };
  });
}

export type AdminMemberRow = {
  userId: string;
  name: string;
  email: string;
  role: "admin" | "member";
  joinedAt: Date;
  isOwner: boolean;
};

export async function getWorkspaceDetail(
  adminUserId: string,
  workspaceId: string,
): Promise<{
  workspace: AdminWorkspaceRow;
  members: AdminMemberRow[];
} | null> {
  return withPlatformAdmin(adminUserId, async (tx) => {
    const [row] = await tx
      .select({
        id: workspace.id,
        name: workspace.name,
        slug: workspace.slug,
        status: workspace.status,
        ownerId: workspace.ownerId,
        ownerName: owner.name,
        ownerEmail: owner.email,
        storageUsedBytes: workspace.storageUsedBytes,
        storageReservedBytes: workspace.storageReservedBytes,
        storageLimitBytes: workspace.storageLimitBytes,
        createdAt: workspace.createdAt,
        suspendedAt: workspace.suspendedAt,
        suspendedReason: workspace.suspendedReason,
      })
      .from(workspace)
      .innerJoin(owner, eq(owner.id, workspace.ownerId))
      .where(eq(workspace.id, workspaceId))
      .limit(1);

    if (!row) return null;

    const members = await tx
      .select({
        userId: user.id,
        name: user.name,
        email: user.email,
        role: workspaceMember.role,
        joinedAt: workspaceMember.createdAt,
      })
      .from(workspaceMember)
      .innerJoin(user, eq(user.id, workspaceMember.userId))
      .where(eq(workspaceMember.workspaceId, workspaceId))
      .orderBy(workspaceMember.createdAt);

    const [membersCount] = await tx
      .select({ total: sql<number>`count(*)` })
      .from(workspaceMember)
      .where(eq(workspaceMember.workspaceId, workspaceId));

    return {
      workspace: {
        ...row,
        memberCount: Number(membersCount?.total ?? 0),
        storageUsedBytes: Number(row.storageUsedBytes),
        storageReservedBytes: Number(row.storageReservedBytes),
        storageLimitBytes: Number(row.storageLimitBytes),
      },
      members: members.map((member) => ({
        ...member,
        isOwner: member.userId === row.ownerId,
      })),
    };
  });
}

/**
 * Suspend or resume a workspace.
 *
 * The only write the admin bypass permits is to the suspension columns on
 * `workspace` (see migration 0010). Nothing is deleted and no storage is
 * released; resuming restores access exactly as it was.
 */
export async function setWorkspaceSuspended(
  adminUserId: string,
  input: { workspaceId: string; suspended: boolean; reason?: string | null },
): Promise<void> {
  await withPlatformAdmin(adminUserId, async (tx) => {
    const updated = await tx
      .update(workspace)
      .set(
        input.suspended
          ? {
              status: "suspended",
              suspendedAt: new Date(),
              suspendedBy: adminUserId,
              suspendedReason: input.reason?.trim().slice(0, 500) || null,
              updatedAt: new Date(),
            }
          : {
              status: "active",
              suspendedAt: null,
              suspendedBy: null,
              suspendedReason: null,
              updatedAt: new Date(),
            },
      )
      .where(eq(workspace.id, input.workspaceId))
      .returning({ id: workspace.id });

    if (updated.length === 0) {
      throw new Error("Workspace not found");
    }
  });
}

export type AdminAuditRow = {
  id: string;
  action: string;
  targetType: string;
  targetId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
};

export async function listRecentActions(
  adminUserId: string,
  limit = 20,
): Promise<AdminAuditRow[]> {
  return withPlatformAdmin(adminUserId, async (tx) => {
    const actor = alias(user, "actor");
    const rows = await tx
      .select({
        id: platformAuditLog.id,
        action: platformAuditLog.action,
        targetType: platformAuditLog.targetType,
        targetId: platformAuditLog.targetId,
        actorName: actor.name,
        actorEmail: actor.email,
        metadata: platformAuditLog.metadata,
        createdAt: platformAuditLog.createdAt,
      })
      .from(platformAuditLog)
      .leftJoin(actor, eq(actor.id, platformAuditLog.actorId))
      .orderBy(desc(platformAuditLog.createdAt))
      .limit(Math.min(100, Math.max(1, limit)));

    return rows;
  });
}

/* ────────────────────────────────────────────────────────────────────────────
 * Storage health
 * ──────────────────────────────────────────────────────────────────────────── */

export type StorageHealth = {
  configured: boolean;
  /** Where the active connection comes from. */
  source: "admin" | "env" | null;
  kind: "s3" | "local" | null;
  /** Local disk only: the folder as the app sees it, and as the host sees it. */
  localDir: string | null;
  localHostPath: string | null;
  freeBytes: number | null;
  /** Set when a saved configuration exists but cannot be used. */
  problem: string | null;
  bucket: string | null;
  endpointHost: string | null;
  lastActionAt: Date | null;
  lastAction: string | null;
};

/**
 * Connection status for the panel. Reports only non-secret facts: nothing here
 * returns the access key or secret.
 */
export async function getStorageHealth(
  adminUserId: string,
): Promise<StorageHealth> {
  const resolution = await resolveStorage();
  const config = resolution.status === "ok" ? resolution.config : null;

  let endpointHost: string | null = null;
  if (config?.kind === "s3") {
    try {
      endpointHost = new URL(config.endpoint).host;
    } catch {
      endpointHost = null;
    }
  }

  const recent = await listRecentActions(adminUserId, 100);
  const last = recent.find((row) => row.action === "storage.self_test") ?? null;

  return {
    configured: config !== null,
    source: config?.source ?? null,
    problem: resolution.status === "broken" ? resolution.reason : null,
    kind: config?.kind ?? null,
    localDir: config?.kind === "local" ? config.dir : null,
    localHostPath:
      config?.kind === "local" ? (env.LOCAL_STORAGE_HOST_PATH ?? null) : null,
    freeBytes:
      config?.kind === "local" ? await freeSpaceBytes(config.dir) : null,
    bucket: config?.kind === "s3" ? config.bucket : null,
    endpointHost,
    lastActionAt: last?.createdAt ?? null,
    lastAction: last?.action ?? null,
  };
}

export type SelfTestResult = {
  ok: boolean;
  steps: { step: string; ok: boolean; detail?: string }[];
};

/**
 * Exercises the configured bucket end to end: write, stat, read, delete.
 *
 * Uses a throwaway object under `_healthcheck/` and always cleans up. This is
 * the only way to answer "do the credentials actually work" without exposing
 * them.
 */
export async function runStorageSelfTest(): Promise<SelfTestResult> {
  const steps: SelfTestResult["steps"] = [];
  const key = `_healthcheck/${crypto.randomUUID()}.txt`;
  const payload = new TextEncoder().encode("nutmeg storage self-test");

  if (!(await storageConfigured())) {
    return {
      ok: false,
      steps: [
        {
          step: "configured",
          ok: false,
          detail:
            "No storage connection is configured. Set one up under Storage in this panel.",
        },
      ],
    };
  }

  try {
    await putObject(key, payload, "text/plain");
    steps.push({ step: "write", ok: true });
  } catch (error) {
    steps.push({
      step: "write",
      ok: false,
      detail: (error as StorageError).userMessage ?? "write failed",
    });
    return { ok: false, steps };
  }

  try {
    const meta = await headObject(key);
    steps.push({
      step: "stat",
      ok: meta !== null && meta.size === payload.byteLength,
      detail: meta ? `${meta.size} bytes` : "object missing",
    });
  } catch {
    steps.push({ step: "stat", ok: false, detail: "HEAD failed" });
  }

  try {
    const head = await getObjectHead(key, 8);
    steps.push({
      step: "read",
      ok: (head?.length ?? 0) > 0,
      detail: head ? `${head.length} bytes read` : "no body returned",
    });
  } catch {
    steps.push({ step: "read", ok: false, detail: "GET failed" });
  }

  try {
    await deleteObject(key);
    const gone = !(await objectExists(key));
    steps.push({
      step: "delete",
      ok: gone,
      detail: gone ? undefined : "still present",
    });
  } catch {
    steps.push({ step: "delete", ok: false, detail: "DELETE failed" });
  }

  return { ok: steps.every((step) => step.ok), steps };
}
