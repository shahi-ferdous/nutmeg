import "server-only";
import { and, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import {
  isAdmin,
  isWorkspaceSuspended,
  type MembershipContext,
} from "@/server/auth-guard";
import type { Transaction } from "@/server/db";
import { tenantScope, withTenant } from "@/server/db/tenant";
import { attachment, project, task, user, workspace } from "@/server/db/schema";
import { env } from "@/server/env";
import { StorageError } from "@/server/storage/errors";
import {
  assertStorageConfigured,
  buildObjectKey,
  deleteObject,
  generateDownloadUrl,
  generateUploadUrl,
  getObjectHead,
  headObject,
  listObjects,
  storageConfigured,
} from "@/server/storage/r2";
import { RESERVATION_TTL_MS } from "@/server/storage/limits";
import {
  assertFileSignature,
  maxBytesFor,
  validateUpload,
} from "@/server/storage/validation";
import { logStorageEvent } from "@/server/storage/log";

/* ────────────────────────────────────────────────────────────────────────────
 * Usage
 * ──────────────────────────────────────────────────────────────────────────── */

export type StorageUsage = {
  usedBytes: number;
  reservedBytes: number;
  limitBytes: number;
  fileCount: number;
  /** 0–100, based on `used` only. */
  percentUsed: number;
};

export async function getStorageUsage(
  ctx: MembershipContext,
): Promise<StorageUsage> {
  return withTenant(tenantScope(ctx), async (tx) => {
    const [row] = await tx
      .select({
        usedBytes: workspace.storageUsedBytes,
        reservedBytes: workspace.storageReservedBytes,
        limitBytes: workspace.storageLimitBytes,
      })
      .from(workspace)
      .where(eq(workspace.id, ctx.workspace.id))
      .limit(1);

    const [counts] = await tx
      .select({ total: sql<number>`count(*)` })
      .from(attachment)
      .where(
        and(
          eq(attachment.workspaceId, ctx.workspace.id),
          eq(attachment.status, "ready"),
          isNull(attachment.deletedAt),
        ),
      );

    const usedBytes = Number(row?.usedBytes ?? 0);
    const limitBytes = Number(row?.limitBytes ?? 0);

    return {
      usedBytes,
      reservedBytes: Number(row?.reservedBytes ?? 0),
      limitBytes,
      fileCount: Number(counts?.total ?? 0),
      percentUsed: limitBytes > 0 ? (usedBytes / limitBytes) * 100 : 0,
    };
  });
}

/**
 * A suspended workspace is a full lockout.
 *
 * The page guard already blocks members from reaching any action, but the
 * service checks too: suspension should hold at every layer, not depend on a
 * caller remembering to go through `requireMembership`.
 */
function assertWorkspaceActive(ctx: MembershipContext): void {
  if (isWorkspaceSuspended(ctx)) {
    throw new StorageError("WORKSPACE_SUSPENDED");
  }
}

/* ────────────────────────────────────────────────────────────────────────────
 * Reservations
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * Release reservations held by abandoned uploads.
 *
 * Runs inside the caller's transaction. `storage_used_bytes` is untouched:
 * a `pending` row was never counted as used, so Case A ("presigned but never
 * uploaded") costs the workspace nothing beyond a temporary reservation.
 */
async function reclaimExpiredReservations(
  tx: Transaction,
  workspaceId: string,
): Promise<{ releasedBytes: number; releasedCount: number }> {
  const expired = await tx
    .select({ id: attachment.id, sizeBytes: attachment.sizeBytes })
    .from(attachment)
    .where(
      and(
        eq(attachment.workspaceId, workspaceId),
        eq(attachment.status, "pending"),
        lt(attachment.reservationExpiresAt, new Date()),
      ),
    )
    .limit(500);

  if (expired.length === 0) return { releasedBytes: 0, releasedCount: 0 };

  const total = expired.reduce((sum, row) => sum + Number(row.sizeBytes), 0);

  await tx
    .update(attachment)
    .set({ status: "failed", updatedAt: new Date() })
    .where(
      inArray(
        attachment.id,
        expired.map((row) => row.id),
      ),
    );

  await tx
    .update(workspace)
    .set({
      storageReservedBytes: sql`greatest(${workspace.storageReservedBytes} - ${total}, 0)`,
      updatedAt: new Date(),
    })
    .where(eq(workspace.id, workspaceId));

  return { releasedBytes: total, releasedCount: expired.length };
}

export async function reclaimExpiredReservationsForWorkspace(
  ctx: MembershipContext,
): Promise<{ releasedBytes: number; releasedCount: number }> {
  return withTenant(tenantScope(ctx), (tx) =>
    reclaimExpiredReservations(tx, ctx.workspace.id),
  );
}

/* ────────────────────────────────────────────────────────────────────────────
 * Upload: presign
 * ──────────────────────────────────────────────────────────────────────────── */

export type UploadTicket = {
  attachmentId: string;
  uploadUrl: string;
  key: string;
  /** The Content-Type the PUT must carry (it is part of the signature). */
  contentType: string;
  expiresInSeconds: number;
};

/**
 * Validate, reserve quota atomically, and return a short-lived presigned PUT.
 *
 * The quota guard lives in the UPDATE's WHERE clause, so two concurrent
 * requests cannot both consume the same headroom: Postgres locks the workspace
 * row and re-evaluates the condition against the committed value.
 */
export async function createUploadTicket(
  ctx: MembershipContext,
  input: { filename: string; contentType: string; size: number },
): Promise<UploadTicket> {
  await assertStorageConfigured();
  assertWorkspaceActive(ctx);

  const image = validateUpload(input);
  const key = buildObjectKey(ctx.workspace.id, image.extension);

  return withTenant(tenantScope(ctx), async (tx) => {
    await reclaimExpiredReservations(tx, ctx.workspace.id);

    const reserved = await tx
      .update(workspace)
      .set({
        storageReservedBytes: sql`${workspace.storageReservedBytes} + ${image.size}`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(workspace.id, ctx.workspace.id),
          sql`${workspace.storageUsedBytes} + ${workspace.storageReservedBytes} + ${image.size} <= ${workspace.storageLimitBytes}`,
        ),
      )
      .returning({ id: workspace.id });

    if (reserved.length === 0) {
      throw new StorageError("QUOTA_EXCEEDED");
    }

    const [created] = await tx
      .insert(attachment)
      .values({
        workspaceId: ctx.workspace.id,
        uploadedBy: ctx.user.id,
        storageKey: key,
        filename: input.filename.trim().slice(0, 255),
        contentType: image.mime,
        extension: image.extension,
        sizeBytes: image.size,
        status: "pending",
        reservationExpiresAt: new Date(Date.now() + RESERVATION_TTL_MS),
      })
      .returning({ id: attachment.id });

    const uploadUrl = await generateUploadUrl(key, image.mime, image.size);

    logStorageEvent("upload.presigned", {
      workspaceId: ctx.workspace.id,
      attachmentId: created.id,
      key,
      bytes: image.size,
    });

    return {
      attachmentId: created.id,
      uploadUrl,
      key,
      contentType: image.mime,
      expiresInSeconds: 300,
    };
  });
}

/* ────────────────────────────────────────────────────────────────────────────
 * Upload: confirm
 * ──────────────────────────────────────────────────────────────────────────── */

export type ConfirmResult = {
  attachmentId: string;
  sizeBytes: number;
};

/**
 * Verify an upload landed in R2 and move its reservation into used.
 *
 * Idempotent: a single conditional UPDATE acts as the winner gate, so calling
 * it twice cannot double-count or create a duplicate row.
 */
export async function confirmUpload(
  ctx: MembershipContext,
  input: {
    attachmentId: string;
    taskId?: string | null;
    width?: number | null;
    height?: number | null;
  },
): Promise<ConfirmResult> {
  await assertStorageConfigured();
  assertWorkspaceActive(ctx);

  return withTenant(tenantScope(ctx), async (tx) => {
    const [row] = await tx
      .select()
      .from(attachment)
      .where(
        and(
          eq(attachment.id, input.attachmentId),
          eq(attachment.workspaceId, ctx.workspace.id),
        ),
      )
      .limit(1);

    if (!row) throw new StorageError("NOT_FOUND");

    // Already confirmed — nothing to do, and nothing to count again.
    if (row.status === "ready") {
      return { attachmentId: row.id, sizeBytes: row.sizeBytes };
    }

    const meta = await headObject(row.storageKey);
    if (!meta || meta.size <= 0) {
      throw new StorageError("UPLOAD_INCOMPLETE");
    }

    if (meta.size > maxBytesFor(row.contentType)) {
      await deleteObject(row.storageKey).catch(() => undefined);
      throw new StorageError("FILE_TOO_LARGE");
    }

    // The only point where the server can see the bytes: confirm the magic
    // number matches the declared type.
    // Enough to recognise any allowed type, and to spot binary posing as text.
    const head = await getObjectHead(row.storageKey, 512);
    try {
      assertFileSignature(head, row.contentType, row.extension);
    } catch (error) {
      await deleteObject(row.storageKey).catch(() => undefined);
      logStorageEvent("upload.signature_rejected", {
        workspaceId: ctx.workspace.id,
        attachmentId: row.id,
        key: row.storageKey,
      });
      throw error;
    }

    let projectId: string | null = row.projectId;
    if (input.taskId) {
      const [owned] = await tx
        .select({ id: task.id, projectId: task.projectId })
        .from(task)
        .where(
          and(
            eq(task.id, input.taskId),
            eq(task.workspaceId, ctx.workspace.id),
          ),
        )
        .limit(1);
      if (!owned) throw new StorageError("NOT_FOUND");
      projectId = owned.projectId;
    }

    // Winner gate: only one caller can move this row out of `pending`.
    const promoted = await tx
      .update(attachment)
      .set({
        status: "ready",
        sizeBytes: meta.size,
        etag: meta.etag,
        width: input.width ?? null,
        height: input.height ?? null,
        taskId: input.taskId ?? row.taskId,
        projectId,
        confirmedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(attachment.id, row.id), eq(attachment.status, "pending")))
      .returning({ id: attachment.id });

    if (promoted.length === 0) {
      const [current] = await tx
        .select({ id: attachment.id, sizeBytes: attachment.sizeBytes })
        .from(attachment)
        .where(eq(attachment.id, row.id))
        .limit(1);
      return { attachmentId: current.id, sizeBytes: current.sizeBytes };
    }

    // Move the reservation into used, re-checking the quota atomically.
    const committed = await tx
      .update(workspace)
      .set({
        storageReservedBytes: sql`greatest(${workspace.storageReservedBytes} - ${row.sizeBytes}, 0)`,
        storageUsedBytes: sql`${workspace.storageUsedBytes} + ${meta.size}`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(workspace.id, ctx.workspace.id),
          sql`${workspace.storageUsedBytes} + ${meta.size} + greatest(${workspace.storageReservedBytes} - ${row.sizeBytes}, 0) <= ${workspace.storageLimitBytes}`,
        ),
      )
      .returning({ id: workspace.id });

    if (committed.length === 0) {
      // Roll back the promotion and drop the object: the workspace cannot pay
      // for it. The reservation is reclaimed by the sweep.
      await deleteObject(row.storageKey).catch(() => undefined);
      logStorageEvent("upload.quota_rejected_on_confirm", {
        workspaceId: ctx.workspace.id,
        attachmentId: row.id,
        key: row.storageKey,
      });
      throw new StorageError("QUOTA_EXCEEDED");
    }

    logStorageEvent("upload.confirmed", {
      workspaceId: ctx.workspace.id,
      attachmentId: row.id,
      bytes: meta.size,
    });

    return { attachmentId: row.id, sizeBytes: meta.size };
  });
}

/* ────────────────────────────────────────────────────────────────────────────
 * Deletion
 * ──────────────────────────────────────────────────────────────────────────── */

async function assertCanDelete(
  ctx: MembershipContext,
  uploadedBy: string,
): Promise<void> {
  if (isAdmin(ctx)) return;
  if (uploadedBy === ctx.user.id) return;
  throw new StorageError("NOT_FOUND");
}

/**
 * Delete an attachment.
 *
 * Idempotent and order-safe: the object goes first (a missing object counts as
 * success), then the row and the accounting. If the row delete fails afterwards
 * the object is already gone, and a retry treats that as success.
 */
export async function deleteAttachment(
  ctx: MembershipContext,
  attachmentId: string,
): Promise<void> {
  assertWorkspaceActive(ctx);

  const row = await withTenant(tenantScope(ctx), async (tx) => {
    const [found] = await tx
      .select()
      .from(attachment)
      .where(
        and(
          eq(attachment.id, attachmentId),
          eq(attachment.workspaceId, ctx.workspace.id),
        ),
      )
      .limit(1);
    return found ?? null;
  });

  if (!row) return;

  await assertCanDelete(ctx, row.uploadedBy);

  await deleteObject(row.storageKey).catch((error) => {
    logStorageEvent("delete.object_failed", {
      workspaceId: ctx.workspace.id,
      attachmentId: row.id,
      key: row.storageKey,
      error: String(error),
    });
  });

  await withTenant(tenantScope(ctx), async (tx) => {
    const deleted = await tx
      .delete(attachment)
      .where(
        and(
          eq(attachment.id, row.id),
          eq(attachment.workspaceId, ctx.workspace.id),
        ),
      )
      .returning({
        status: attachment.status,
        sizeBytes: attachment.sizeBytes,
      });

    if (deleted.length === 0) return;

    const { status, sizeBytes } = deleted[0];
    const bytes = Number(sizeBytes);

    if (status === "ready") {
      await tx
        .update(workspace)
        .set({
          storageUsedBytes: sql`greatest(${workspace.storageUsedBytes} - ${bytes}, 0)`,
          updatedAt: new Date(),
        })
        .where(eq(workspace.id, ctx.workspace.id));
    } else if (status === "pending") {
      await tx
        .update(workspace)
        .set({
          storageReservedBytes: sql`greatest(${workspace.storageReservedBytes} - ${bytes}, 0)`,
          updatedAt: new Date(),
        })
        .where(eq(workspace.id, ctx.workspace.id));
    }
  });
}

/* ────────────────────────────────────────────────────────────────────────────
 * Read
 * ──────────────────────────────────────────────────────────────────────────── */

export async function getAttachmentForRead(
  ctx: MembershipContext,
  attachmentId: string,
): Promise<{
  id: string;
  storageKey: string;
  contentType: string;
  filename: string;
  status: string;
} | null> {
  // A suspended workspace is fully locked out, including reads.
  if (isWorkspaceSuspended(ctx)) return null;

  const rows = await withTenant(tenantScope(ctx), (tx) =>
    tx
      .select({
        id: attachment.id,
        storageKey: attachment.storageKey,
        contentType: attachment.contentType,
        filename: attachment.filename,
        status: attachment.status,
      })
      .from(attachment)
      .where(
        and(
          eq(attachment.id, attachmentId),
          eq(attachment.workspaceId, ctx.workspace.id),
          isNull(attachment.deletedAt),
        ),
      )
      .limit(1),
  );

  return rows[0] ?? null;
}

/** Fresh, short-lived URL for one private object. */
export async function createDownloadUrl(
  ctx: MembershipContext,
  attachmentId: string,
): Promise<{ url: string; expiresInSeconds: number } | null> {
  if (isWorkspaceSuspended(ctx)) return null;

  const file = await getAttachmentForRead(ctx, attachmentId);
  if (!file) return null;
  if (file.status !== "ready") throw new StorageError("NOT_READY");

  const url = await generateDownloadUrl(file.storageKey, {
    contentType: file.contentType,
    filename: file.filename,
  });
  return { url, expiresInSeconds: env.STORAGE_PRESIGN_GET_TTL };
}

/* ────────────────────────────────────────────────────────────────────────────
 * Listing and organisation
 * ──────────────────────────────────────────────────────────────────────────── */

export type AttachmentRow = {
  id: string;
  filename: string;
  extension: string;
  contentType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  status: string;
  createdAt: Date;
  projectId: string | null;
  projectName: string | null;
  taskId: string | null;
  taskTitle: string | null;
  uploadedBy: string;
  uploaderName: string | null;
};

export async function listAttachments(
  ctx: MembershipContext,
  options: { search?: string; sort?: "size" | "recent" } = {},
): Promise<AttachmentRow[]> {
  return withTenant(tenantScope(ctx), async (tx) => {
    const rows = await tx
      .select({
        id: attachment.id,
        filename: attachment.filename,
        extension: attachment.extension,
        contentType: attachment.contentType,
        sizeBytes: attachment.sizeBytes,
        width: attachment.width,
        height: attachment.height,
        status: attachment.status,
        createdAt: attachment.createdAt,
        projectId: attachment.projectId,
        projectName: project.name,
        taskId: attachment.taskId,
        taskTitle: task.title,
        uploadedBy: attachment.uploadedBy,
        uploaderName: user.name,
      })
      .from(attachment)
      .leftJoin(task, eq(task.id, attachment.taskId))
      .leftJoin(project, eq(project.id, attachment.projectId))
      .innerJoin(user, eq(user.id, attachment.uploadedBy))
      .where(
        and(
          eq(attachment.workspaceId, ctx.workspace.id),
          isNull(attachment.deletedAt),
          options.search
            ? sql`${attachment.filename} ilike ${"%" + options.search.replace(/[%_]/g, "") + "%"}`
            : undefined,
        ),
      )
      .orderBy(
        options.sort === "recent"
          ? desc(attachment.createdAt)
          : desc(attachment.sizeBytes),
      )
      .limit(500);

    return rows.map((row) => ({
      ...row,
      sizeBytes: Number(row.sizeBytes),
    }));
  });
}

/**
 * Re-point a file at a different project/task.
 *
 * The R2 object key never changes — organisation is a database concern, so no
 * object is copied and no extra R2 operations are spent.
 */
export async function updateAttachmentAssociation(
  ctx: MembershipContext,
  input: {
    attachmentId: string;
    projectId?: string | null;
    taskId?: string | null;
  },
): Promise<void> {
  await withTenant(tenantScope(ctx), async (tx) => {
    const [row] = await tx
      .select({ id: attachment.id })
      .from(attachment)
      .where(
        and(
          eq(attachment.id, input.attachmentId),
          eq(attachment.workspaceId, ctx.workspace.id),
        ),
      )
      .limit(1);
    if (!row) throw new StorageError("NOT_FOUND");

    let projectId = input.projectId;
    if (input.taskId) {
      const [owned] = await tx
        .select({ projectId: task.projectId })
        .from(task)
        .where(
          and(
            eq(task.id, input.taskId),
            eq(task.workspaceId, ctx.workspace.id),
          ),
        )
        .limit(1);
      if (!owned) throw new StorageError("NOT_FOUND");
      projectId = owned.projectId;
    }

    await tx
      .update(attachment)
      .set({
        taskId: input.taskId ?? null,
        projectId: projectId ?? null,
        updatedAt: new Date(),
      })
      .where(eq(attachment.id, row.id));
  });
}

/* ────────────────────────────────────────────────────────────────────────────
 * Orphans and reconciliation
 * ──────────────────────────────────────────────────────────────────────────── */

export type OrphanReason = "expired_upload" | "unreferenced";

export type OrphanRow = AttachmentRow & { reason: OrphanReason };

/**
 * Objects that are candidates for cleanup:
 *
 * - `expired_upload` — a presigned URL was issued but the upload was never
 *   confirmed (Case A / B). The object may or may not exist in R2.
 * - `unreferenced` — confirmed, but no live task references it (an image
 *   removed from a description, or a deleted task).
 */
export async function listOrphanAttachments(
  ctx: MembershipContext,
): Promise<OrphanRow[]> {
  const [all, liveTasks] = await Promise.all([
    listAttachments(ctx, { sort: "size" }),
    withTenant(tenantScope(ctx), (tx) =>
      tx
        .select({ id: task.id, description: task.description })
        .from(task)
        .where(
          and(eq(task.workspaceId, ctx.workspace.id), isNull(task.deletedAt)),
        ),
    ),
  ]);

  const liveTaskIds = new Set(liveTasks.map((row) => row.id));
  const descriptionText = liveTasks
    .map((row) => JSON.stringify(row.description ?? ""))
    .join("\n");

  const orphans: OrphanRow[] = [];
  for (const item of all) {
    if (item.status === "failed") {
      orphans.push({ ...item, reason: "expired_upload" });
      continue;
    }
    if (item.taskId && liveTaskIds.has(item.taskId)) continue;
    if (descriptionText.includes(item.id)) continue;
    orphans.push({ ...item, reason: "unreferenced" });
  }
  return orphans;
}

/** Recompute the counters from the attachment rows. */
export async function reconcileStorageUsage(
  ctx: MembershipContext,
): Promise<StorageUsage> {
  return withTenant(tenantScope(ctx), async (tx) => {
    const [sums] = await tx
      .select({
        used: sql<number>`coalesce(sum(case when ${attachment.status} = 'ready' then ${attachment.sizeBytes} else 0 end), 0)`,
        reserved: sql<number>`coalesce(sum(case when ${attachment.status} = 'pending' then ${attachment.sizeBytes} else 0 end), 0)`,
        count: sql<number>`count(*) filter (where ${attachment.status} = 'ready')`,
      })
      .from(attachment)
      .where(
        and(
          eq(attachment.workspaceId, ctx.workspace.id),
          isNull(attachment.deletedAt),
        ),
      );

    const usedBytes = Number(sums?.used ?? 0);
    const reservedBytes = Number(sums?.reserved ?? 0);

    const [updated] = await tx
      .update(workspace)
      .set({
        storageUsedBytes: usedBytes,
        storageReservedBytes: reservedBytes,
        updatedAt: new Date(),
      })
      .where(eq(workspace.id, ctx.workspace.id))
      .returning({ limitBytes: workspace.storageLimitBytes });

    logStorageEvent("storage.reconciled", {
      workspaceId: ctx.workspace.id,
      bytes: usedBytes,
    });

    const limitBytes = Number(updated.limitBytes);
    return {
      usedBytes,
      reservedBytes,
      limitBytes,
      fileCount: Number(sums?.count ?? 0),
      percentUsed: limitBytes > 0 ? (usedBytes / limitBytes) * 100 : 0,
    };
  });
}

export type BucketReconciliation = {
  scannedObjects: number;
  missingFromBucket: string[];
  orphanedInBucket: string[];
};

/**
 * Compare database rows against the actual bucket contents for this workspace.
 *
 * Deliberately uses `ListObjects` — but only here, in an admin-triggered
 * reconciliation, never on an application screen.
 */
export async function reconcileWithBucket(
  ctx: MembershipContext,
): Promise<BucketReconciliation> {
  await assertStorageConfigured();

  const prefix = `workspaces/${ctx.workspace.id}/files/`;
  const bucketKeys = new Set<string>();
  let token: string | undefined;

  do {
    const page = await listObjects(prefix, token);
    for (const object of page.objects) bucketKeys.add(object.key);
    token = page.nextToken ?? undefined;
  } while (token);

  const rows = await withTenant(tenantScope(ctx), (tx) =>
    tx
      .select({ id: attachment.id, storageKey: attachment.storageKey })
      .from(attachment)
      .where(eq(attachment.workspaceId, ctx.workspace.id)),
  );

  const dbKeys = new Set(rows.map((row) => row.storageKey));

  return {
    scannedObjects: bucketKeys.size,
    missingFromBucket: rows
      .filter((row) => !bucketKeys.has(row.storageKey))
      .map((row) => row.storageKey),
    orphanedInBucket: [...bucketKeys].filter((key) => !dbKeys.has(key)),
  };
}

export { storageConfigured };
