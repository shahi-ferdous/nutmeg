"use server";

import { revalidatePath } from "next/cache";
import { fail, ok, runAction, type ActionResult } from "@/lib/result";
import {
  bulkDeleteAttachmentsSchema,
  confirmUploadSchema,
  deleteAttachmentSchema,
  presignUploadSchema,
} from "@/lib/validators";
import { requireMembership } from "@/server/auth-guard";
import { rateLimit } from "@/server/rate-limit";
import {
  confirmUpload,
  createDownloadUrl,
  createUploadTicket,
  deleteAttachment,
  listOrphanAttachments,
  reclaimExpiredReservationsForWorkspace,
  reconcileStorageUsage,
  reconcileWithBucket,
  updateAttachmentAssociation,
  type AttachmentRow,
  type BucketReconciliation,
  type OrphanRow,
  type StorageUsage,
  type UploadTicket,
} from "@/server/services/storage";

/** Step 1 of an upload: validate, reserve quota, hand back a presigned PUT. */
export async function createUploadTicketAction(input: {
  slug: string;
  filename: string;
  contentType: string;
  size: number;
}): Promise<ActionResult<UploadTicket>> {
  return runAction(async () => {
    const parsed = presignUploadSchema.parse(input);
    const ctx = await requireMembership(input.slug);

    if (!rateLimit(`upload:${ctx.user.id}`, 60, 60_000)) {
      return fail("Too many uploads. Please slow down and try again.");
    }

    const ticket = await createUploadTicket(ctx, parsed);
    return ok(ticket);
  });
}

/** Step 2 of an upload: verify the object and count it exactly once. */
export async function confirmUploadAction(input: {
  slug: string;
  attachmentId: string;
  taskId?: string | null;
  width?: number | null;
  height?: number | null;
}): Promise<ActionResult<{ attachmentId: string; sizeBytes: number }>> {
  return runAction(async () => {
    const parsed = confirmUploadSchema.parse(input);
    const ctx = await requireMembership(input.slug);
    const result = await confirmUpload(ctx, parsed);
    revalidatePath(`/w/${input.slug}`, "layout");
    return ok(result);
  });
}

/** A fresh short-lived URL. The database never stores presigned URLs. */
export async function createDownloadUrlAction(input: {
  slug: string;
  attachmentId: string;
}): Promise<ActionResult<{ url: string; expiresInSeconds: number }>> {
  return runAction(async () => {
    const parsed = deleteAttachmentSchema.parse({
      attachmentId: input.attachmentId,
    });
    const ctx = await requireMembership(input.slug);

    if (!rateLimit(`download:${ctx.user.id}`, 600, 60_000)) {
      return fail("Too many requests. Please slow down and try again.");
    }

    const result = await createDownloadUrl(ctx, parsed.attachmentId);
    if (!result) return fail("That file could not be found.");
    return ok(result);
  });
}

export async function deleteAttachmentAction(input: {
  slug: string;
  attachmentId: string;
}): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const parsed = deleteAttachmentSchema.parse(input);
    const ctx = await requireMembership(input.slug);
    await deleteAttachment(ctx, parsed.attachmentId);
    revalidatePath(`/w/${input.slug}/settings/storage`);
    return ok();
  });
}

export async function updateAttachmentAssociationAction(input: {
  slug: string;
  attachmentId: string;
  projectId?: string | null;
  taskId?: string | null;
}): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const parsed = deleteAttachmentSchema.parse({
      attachmentId: input.attachmentId,
    });
    const ctx = await requireMembership(input.slug);
    await updateAttachmentAssociation(ctx, {
      attachmentId: parsed.attachmentId,
      projectId: input.projectId ?? null,
      taskId: input.taskId ?? null,
    });
    revalidatePath(`/w/${input.slug}/settings/storage`);
    return ok();
  });
}

export async function bulkDeleteAttachmentsAction(input: {
  slug: string;
  attachmentIds: string[];
}): Promise<ActionResult<{ deleted: number }>> {
  return runAction(async () => {
    const parsed = bulkDeleteAttachmentsSchema.parse(input);
    const ctx = await requireMembership(input.slug, "admin");
    for (const attachmentId of parsed.attachmentIds) {
      await deleteAttachment(ctx, attachmentId);
    }
    revalidatePath(`/w/${input.slug}/settings/storage`);
    return ok({ deleted: parsed.attachmentIds.length });
  });
}

export async function listOrphansAction(input: {
  slug: string;
}): Promise<ActionResult<OrphanRow[]>> {
  return runAction(async () => {
    const ctx = await requireMembership(input.slug, "admin");
    const orphans = await listOrphanAttachments(ctx);
    return ok(orphans);
  });
}

export async function reclaimReservationsAction(input: {
  slug: string;
}): Promise<ActionResult<{ releasedBytes: number; releasedCount: number }>> {
  return runAction(async () => {
    const ctx = await requireMembership(input.slug, "admin");
    const result = await reclaimExpiredReservationsForWorkspace(ctx);
    revalidatePath(`/w/${input.slug}/settings/storage`);
    return ok(result);
  });
}

export async function reconcileStorageAction(input: {
  slug: string;
}): Promise<ActionResult<StorageUsage>> {
  return runAction(async () => {
    const ctx = await requireMembership(input.slug, "admin");
    const usage = await reconcileStorageUsage(ctx);
    revalidatePath(`/w/${input.slug}/settings/storage`);
    return ok(usage);
  });
}

/** Compares database rows against the bucket. Admin-only, on demand. */
export async function reconcileBucketAction(input: {
  slug: string;
}): Promise<ActionResult<BucketReconciliation>> {
  return runAction(async () => {
    const ctx = await requireMembership(input.slug, "admin");
    const report = await reconcileWithBucket(ctx);
    return ok(report);
  });
}

export type { AttachmentRow, StorageUsage };
