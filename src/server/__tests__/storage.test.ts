import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MembershipContext } from "@/server/auth-guard";
import { withTenant, tenantScope } from "@/server/db/tenant";
import { attachment, workspace } from "@/server/db/schema";
import { StorageError } from "@/server/storage/errors";
import { env } from "@/server/env";
import {
  confirmUpload,
  createDownloadUrl,
  createUploadTicket,
  deleteAttachment,
  getStorageUsage,
  listAttachments,
  reclaimExpiredReservationsForWorkspace,
  reconcileStorageUsage,
  reconcileWithBucket,
  getAttachmentForRead,
} from "@/server/services/storage";
import {
  gifBytes,
  htmlBytes,
  jpegBytes,
  pngBytes,
  webpBytes,
} from "@/test/images";
import { createUser, seedWorkspace } from "@/test/factories";
import {
  getSignedUrlMock,
  putDirect,
  resetS3Mock,
  store,
} from "@/test/s3-mock";

vi.mock(
  "@aws-sdk/client-s3",
  async () => (await import("@/test/s3-mock")).s3Module,
);
vi.mock(
  "@aws-sdk/s3-request-presigner",
  async () => (await import("@/test/s3-mock")).presignerModule,
);

async function counters(ctx: MembershipContext) {
  return withTenant(tenantScope(ctx), async (tx) => {
    const [row] = await tx
      .select({
        used: workspace.storageUsedBytes,
        reserved: workspace.storageReservedBytes,
        limit: workspace.storageLimitBytes,
      })
      .from(workspace)
      .where(eq(workspace.id, ctx.workspace.id))
      .limit(1);
    return {
      used: Number(row.used),
      reserved: Number(row.reserved),
      limit: Number(row.limit),
    };
  });
}

async function setLimit(ctx: MembershipContext, limitBytes: number) {
  await withTenant(tenantScope(ctx), (tx) =>
    tx
      .update(workspace)
      .set({ storageLimitBytes: limitBytes })
      .where(eq(workspace.id, ctx.workspace.id)),
  );
}

let workspaceCounter = 0;

async function setup() {
  const owner = await createUser("Owner");
  const seeded = await seedWorkspace(owner, `Acme ${++workspaceCounter}`);
  return { owner, ...seeded };
}

/** presign → simulate the browser PUT → confirm */
async function uploadReady(
  ctx: MembershipContext,
  options: {
    filename?: string;
    contentType?: string;
    bytes?: Uint8Array;
    taskId?: string | null;
    declaredSize?: number;
  } = {},
) {
  const bytes = options.bytes ?? pngBytes();
  const contentType = options.contentType ?? "image/png";
  const ticket = await createUploadTicket(ctx, {
    filename: options.filename ?? "photo.png",
    contentType,
    size: options.declaredSize ?? bytes.byteLength,
  });
  putDirect(ticket.key, bytes, contentType);
  const confirmed = await confirmUpload(ctx, {
    attachmentId: ticket.attachmentId,
    taskId: options.taskId ?? null,
  });
  return { ticket, confirmed, bytes };
}

beforeEach(() => {
  resetS3Mock();
});

describe("object keys and presigned uploads", () => {
  it("uses a workspace-scoped uuid key containing no user input", async () => {
    const { ctx } = await setup();

    const ticket = await createUploadTicket(ctx, {
      filename: "my holiday <script>.png",
      contentType: "image/png",
      size: 128,
    });

    expect(ticket.key).toMatch(
      new RegExp(`^workspaces/${ctx.workspace.id}/files/[0-9a-f-]{36}\\.png$`),
    );
    expect(ticket.key).not.toContain("holiday");
    expect(ticket.key).not.toContain("script");
    expect(ticket.uploadUrl).toContain(ticket.key);
    expect(ticket.expiresInSeconds).toBe(300);

    // Short-lived, per spec.
    const expires = getSignedUrlMock.mock.calls.at(-1)?.[2]?.expiresIn;
    expect(expires).toBe(300);
  });

  it("issues a short-lived download URL and never persists it", async () => {
    const { ctx } = await setup();
    const { ticket } = await uploadReady(ctx);

    const signed = await createDownloadUrl(ctx, ticket.attachmentId);
    expect(signed?.url).toContain(ticket.key);
    expect(signed?.expiresInSeconds).toBeGreaterThan(0);

    const rows = await listAttachments(ctx);
    expect(JSON.stringify(rows)).not.toContain("r2.test");
  });
});

describe("image validation", () => {
  it.each([
    ["image/png", pngBytes(), "photo.png"],
    ["image/jpeg", jpegBytes(), "photo.jpg"],
    ["image/webp", webpBytes(), "photo.webp"],
    ["image/gif", gifBytes(), "photo.gif"],
  ])("accepts %s", async (contentType, bytes, filename) => {
    const { ctx } = await setup();
    const ticket = await createUploadTicket(ctx, {
      filename,
      contentType,
      size: bytes.byteLength,
    });
    expect(ticket.attachmentId).toBeTruthy();
  });

  it("rejects SVG, which is an XSS vector", async () => {
    const { ctx } = await setup();
    await expect(
      createUploadTicket(ctx, {
        filename: "logo.svg",
        contentType: "image/svg+xml",
        size: 128,
      }),
    ).rejects.toMatchObject({ code: "UNSUPPORTED_TYPE" });
  });

  it("rejects non-image types", async () => {
    const { ctx } = await setup();
    await expect(
      createUploadTicket(ctx, {
        filename: "payload.html",
        contentType: "text/html",
        size: 128,
      }),
    ).rejects.toMatchObject({ code: "UNSUPPORTED_TYPE" });
  });

  it("rejects an extension that disagrees with the declared type", async () => {
    const { ctx } = await setup();
    await expect(
      createUploadTicket(ctx, {
        filename: "photo.jpg",
        contentType: "image/png",
        size: 128,
      }),
    ).rejects.toMatchObject({ code: "UNSUPPORTED_TYPE" });
  });

  it("rejects a file over the size cap", async () => {
    const { ctx } = await setup();
    await expect(
      createUploadTicket(ctx, {
        filename: "big.png",
        contentType: "image/png",
        size: env.MAX_UPLOAD_BYTES + 1,
      }),
    ).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
  });

  it("rejects a non-image payload that claims to be a PNG", async () => {
    const { ctx } = await setup();
    const bytes = htmlBytes();
    const ticket = await createUploadTicket(ctx, {
      filename: "evil.png",
      contentType: "image/png",
      size: bytes.byteLength,
    });
    putDirect(ticket.key, bytes, "image/png");

    await expect(
      confirmUpload(ctx, { attachmentId: ticket.attachmentId }),
    ).rejects.toMatchObject({ code: "INVALID_UPLOAD" });

    // The object is removed rather than left in the bucket.
    expect(store.has(ticket.key)).toBe(false);
  });
});

describe("quota enforcement", () => {
  it("refuses a presign that would exceed the limit", async () => {
    const { ctx } = await setup();
    await setLimit(ctx, 1000);

    const ticket = await createUploadTicket(ctx, {
      filename: "a.png",
      contentType: "image/png",
      size: 800,
    });
    expect(ticket.attachmentId).toBeTruthy();

    await expect(
      createUploadTicket(ctx, {
        filename: "b.png",
        contentType: "image/png",
        size: 800,
      }),
    ).rejects.toMatchObject({ code: "QUOTA_EXCEEDED" });
  });

  it("allows an upload that lands exactly on the limit", async () => {
    const { ctx } = await setup();
    await setLimit(ctx, 1000);

    const ticket = await createUploadTicket(ctx, {
      filename: "exact.png",
      contentType: "image/png",
      size: 1000,
    });
    expect(ticket.attachmentId).toBeTruthy();
  });

  it("cannot be exceeded by concurrent presigns (Case F)", async () => {
    const { ctx } = await setup();
    await setLimit(ctx, 1000);

    const results = await Promise.allSettled([
      createUploadTicket(ctx, {
        filename: "one.png",
        contentType: "image/png",
        size: 800,
      }),
      createUploadTicket(ctx, {
        filename: "two.png",
        contentType: "image/png",
        size: 800,
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      code: "QUOTA_EXCEEDED",
    });

    const { reserved, limit } = await counters(ctx);
    expect(reserved).toBeLessThanOrEqual(limit);
  });

  it("counts the real object size, not the declared one", async () => {
    const { ctx } = await setup();

    await uploadReady(ctx, { declaredSize: 10, bytes: pngBytes(2048) });

    const { used } = await counters(ctx);
    expect(used).toBe(2048);
    const usage = await getStorageUsage(ctx);
    expect(usage.usedBytes).toBe(2048);
    expect(usage.fileCount).toBe(1);
  });
});

describe("confirmation", () => {
  it("is idempotent and never double-counts", async () => {
    const { ctx } = await setup();
    const { ticket, confirmed } = await uploadReady(ctx);

    const second = await confirmUpload(ctx, {
      attachmentId: ticket.attachmentId,
    });

    expect(second.sizeBytes).toBe(confirmed.sizeBytes);

    const { used, reserved } = await counters(ctx);
    expect(used).toBe(confirmed.sizeBytes);
    expect(reserved).toBe(0);

    const rows = await listAttachments(ctx);
    expect(rows).toHaveLength(1);
  });

  it("handles a missing object without touching usage", async () => {
    const { ctx } = await setup();
    const ticket = await createUploadTicket(ctx, {
      filename: "gone.png",
      contentType: "image/png",
      size: 512,
    });

    await expect(
      confirmUpload(ctx, { attachmentId: ticket.attachmentId }),
    ).rejects.toMatchObject({ code: "UPLOAD_INCOMPLETE" });

    const { used } = await counters(ctx);
    expect(used).toBe(0);
  });

  it("rejects an attachment belonging to another workspace", async () => {
    const a = await setup();
    const b = await setup();
    const { ticket } = await uploadReady(a.ctx);

    await expect(
      confirmUpload(b.ctx, { attachmentId: ticket.attachmentId }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("deletion", () => {
  it("releases the bytes and is repeatable", async () => {
    const { ctx } = await setup();
    const { ticket } = await uploadReady(ctx);
    expect((await counters(ctx)).used).toBeGreaterThan(0);

    await deleteAttachment(ctx, ticket.attachmentId);
    expect((await counters(ctx)).used).toBe(0);
    expect(store.has(ticket.key)).toBe(false);

    // Second delete is a no-op, not an error.
    await deleteAttachment(ctx, ticket.attachmentId);
    expect((await counters(ctx)).used).toBe(0);
  });

  it("succeeds when the object is already gone from R2", async () => {
    const { ctx } = await setup();
    const { ticket } = await uploadReady(ctx);
    store.delete(ticket.key);

    await deleteAttachment(ctx, ticket.attachmentId);
    expect((await counters(ctx)).used).toBe(0);
  });

  it("cannot delete another workspace's file", async () => {
    const a = await setup();
    const b = await setup();
    const { ticket } = await uploadReady(a.ctx);

    await deleteAttachment(b.ctx, ticket.attachmentId);

    const rows = await listAttachments(a.ctx);
    expect(rows).toHaveLength(1);
    expect((await counters(a.ctx)).used).toBeGreaterThan(0);
  });
});

describe("tenant isolation", () => {
  it("does not expose an attachment to another workspace", async () => {
    const a = await setup();
    const b = await setup();
    const { ticket } = await uploadReady(a.ctx);

    expect(
      await getAttachmentForRead(a.ctx, ticket.attachmentId),
    ).not.toBeNull();
    expect(await getAttachmentForRead(b.ctx, ticket.attachmentId)).toBeNull();
    expect(await createDownloadUrl(b.ctx, ticket.attachmentId)).toBeNull();
  });
});

describe("reservations and reconciliation", () => {
  it("reclaims abandoned uploads after the reservation expires", async () => {
    const { ctx } = await setup();
    await createUploadTicket(ctx, {
      filename: "abandoned.png",
      contentType: "image/png",
      size: 4096,
    });

    expect((await counters(ctx)).reserved).toBe(4096);

    // Expire it, then sweep.
    await withTenant(tenantScope(ctx), (tx) =>
      tx
        .update(attachment)
        .set({ reservationExpiresAt: new Date(Date.now() - 60_000) })
        .where(eq(attachment.workspaceId, ctx.workspace.id)),
    );

    const released = await reclaimExpiredReservationsForWorkspace(ctx);
    expect(released.releasedCount).toBe(1);
    expect((await counters(ctx)).reserved).toBe(0);

    // Case A: used was never incremented.
    expect((await counters(ctx)).used).toBe(0);
  });

  it("recomputes counters from the rows", async () => {
    const { ctx } = await setup();
    await uploadReady(ctx);

    await withTenant(tenantScope(ctx), (tx) =>
      tx
        .update(workspace)
        .set({ storageUsedBytes: 999_999 })
        .where(eq(workspace.id, ctx.workspace.id)),
    );

    const usage = await reconcileStorageUsage(ctx);
    expect(usage.usedBytes).toBe(pngBytes().byteLength);
    expect((await counters(ctx)).used).toBe(pngBytes().byteLength);
  });

  it("reports drift between the database and the bucket", async () => {
    const { ctx } = await setup();
    const { ticket } = await uploadReady(ctx);

    // An object with no database row.
    putDirect(
      `workspaces/${ctx.workspace.id}/files/00000000-0000-4000-8000-000000000000.png`,
      pngBytes(),
      "image/png",
    );
    // A row whose object disappeared.
    const second = await uploadReady(ctx, { filename: "second.png" });
    store.delete(second.ticket.key);

    const report = await reconcileWithBucket(ctx);
    expect(report.orphanedInBucket).toHaveLength(1);
    expect(report.missingFromBucket).toEqual([second.ticket.key]);
    expect(report.scannedObjects).toBe(2);
    expect(ticket.key).toBeTruthy();
  });
});

describe("storage errors", () => {
  it("exposes a curated message and a code", () => {
    const error = new StorageError("QUOTA_EXCEEDED");
    expect(error.code).toBe("QUOTA_EXCEEDED");
    expect(error.userMessage).toContain("storage limit");
  });
});
