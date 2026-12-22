import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { withTenant, tenantScope } from "@/server/db/tenant";
import { attachment } from "@/server/db/schema";
import { createUploadTicket, confirmUpload } from "@/server/services/storage";
import { createUser, seedWorkspace } from "@/test/factories";
import { putDirect, resetS3Mock } from "@/test/s3-mock";
import { pngBytes } from "@/test/images";

vi.mock(
  "@aws-sdk/client-s3",
  async () => (await import("@/test/s3-mock")).s3Module,
);
vi.mock(
  "@aws-sdk/s3-request-presigner",
  async () => (await import("@/test/s3-mock")).presignerModule,
);

// Only the session lookup is stubbed; the route's own logic runs for real.
vi.mock("@/server/auth-guard", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/auth-guard")>();
  return { ...actual, getMembershipBySlug: vi.fn() };
});

const { getMembershipBySlug } = await import("@/server/auth-guard");
const redirectRoute = await import("../../app/api/files/[slug]/[id]/route");
const urlRoute = await import("../../app/api/files/[slug]/[id]/url/route");

const membershipMock = vi.mocked(getMembershipBySlug);

function callRoute(
  handler: (request: Request, ctx: never) => Promise<Response>,
  slug: string,
  id: string,
) {
  return handler(new Request(`http://localhost/api/files/${slug}/${id}`), {
    params: Promise.resolve({ slug, id }),
  } as never);
}

async function setupWithFile() {
  const owner = await createUser("Owner");
  const seeded = await seedWorkspace(owner, `Route ${crypto.randomUUID()}`);
  const bytes = pngBytes(128);
  const ticket = await createUploadTicket(seeded.ctx, {
    filename: "photo.png",
    contentType: "image/png",
    size: bytes.byteLength,
  });
  putDirect(ticket.key, bytes, "image/png");
  const confirmed = await confirmUpload(seeded.ctx, {
    attachmentId: ticket.attachmentId,
  });
  return { ...seeded, ticket, confirmed };
}

beforeEach(() => {
  resetS3Mock();
  membershipMock.mockReset();
});

describe("GET /api/files/[slug]/[id]", () => {
  it("redirects a member to a short-lived presigned URL", async () => {
    const { ctx, ticket } = await setupWithFile();
    membershipMock.mockResolvedValue(ctx as never);

    const response = await callRoute(
      redirectRoute.GET,
      ctx.workspace.slug,
      ticket.attachmentId,
    );

    expect(response.status).toBe(307);
    const location = response.headers.get("Location") ?? "";
    expect(location).toContain(ticket.key);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");

    // The presigned URL is short-lived, not permanent.
    const expires = new URL(location).searchParams.get("x-mock-expires");
    expect(Number(expires)).toBeGreaterThan(0);
    expect(Number(expires)).toBeLessThanOrEqual(604800);
  });

  it("404s an unauthenticated caller", async () => {
    const { ctx, ticket } = await setupWithFile();
    membershipMock.mockResolvedValue(null);

    const response = await callRoute(
      redirectRoute.GET,
      ctx.workspace.slug,
      ticket.attachmentId,
    );
    expect(response.status).toBe(404);
  });

  it("404s an unknown attachment", async () => {
    const { ctx } = await setupWithFile();
    membershipMock.mockResolvedValue(ctx as never);

    const response = await callRoute(
      redirectRoute.GET,
      ctx.workspace.slug,
      crypto.randomUUID(),
    );
    expect(response.status).toBe(404);
  });

  it("404s an attachment that belongs to another workspace", async () => {
    const a = await setupWithFile();
    const b = await setupWithFile();
    membershipMock.mockResolvedValue(b.ctx as never);

    // b's session, a's attachment id.
    const response = await callRoute(
      redirectRoute.GET,
      b.ctx.workspace.slug,
      a.ticket.attachmentId,
    );
    expect(response.status).toBe(404);
  });

  it("404s an attachment that was never confirmed", async () => {
    const { ctx } = await setupWithFile();
    membershipMock.mockResolvedValue(ctx as never);

    const pending = await createUploadTicket(ctx, {
      filename: "pending.png",
      contentType: "image/png",
      size: 64,
    });

    const response = await callRoute(
      redirectRoute.GET,
      ctx.workspace.slug,
      pending.attachmentId,
    );
    expect(response.status).toBe(404);
  });
});

describe("GET /api/files/[slug]/[id]/url", () => {
  it("returns a fresh presigned URL as JSON", async () => {
    const { ctx, ticket } = await setupWithFile();
    membershipMock.mockResolvedValue(ctx as never);

    const response = await callRoute(
      urlRoute.GET,
      ctx.workspace.slug,
      ticket.attachmentId,
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      url: string;
      expiresInSeconds: number;
    };
    expect(body.url).toContain(ticket.key);
    expect(body.expiresInSeconds).toBeGreaterThan(0);
  });

  it("409s a file that is still pending", async () => {
    const { ctx } = await setupWithFile();
    membershipMock.mockResolvedValue(ctx as never);

    const pending = await createUploadTicket(ctx, {
      filename: "pending.png",
      contentType: "image/png",
      size: 64,
    });

    const response = await callRoute(
      urlRoute.GET,
      ctx.workspace.slug,
      pending.attachmentId,
    );
    expect(response.status).toBe(409);
  });

  it("404s an unauthenticated caller", async () => {
    const { ctx, ticket } = await setupWithFile();
    membershipMock.mockResolvedValue(null);

    const response = await callRoute(
      urlRoute.GET,
      ctx.workspace.slug,
      ticket.attachmentId,
    );
    expect(response.status).toBe(404);
  });
});

describe("row state after confirmation", () => {
  it("stores the verified size, not the declared one", async () => {
    const owner = await createUser("Owner");
    const seeded = await seedWorkspace(owner, `Row ${crypto.randomUUID()}`);
    const bytes = pngBytes(4096);

    const ticket = await createUploadTicket(seeded.ctx, {
      filename: "photo.png",
      contentType: "image/png",
      size: 10,
    });
    putDirect(ticket.key, bytes, "image/png");
    await confirmUpload(seeded.ctx, { attachmentId: ticket.attachmentId });

    const [row] = await withTenant(tenantScope(seeded.ctx), (tx) =>
      tx
        .select()
        .from(attachment)
        .where(eq(attachment.id, ticket.attachmentId))
        .limit(1),
    );

    expect(row.status).toBe("ready");
    expect(Number(row.sizeBytes)).toBe(4096);
    expect(row.etag).toBeTruthy();
    expect(row.storageKey).toBe(ticket.key);
    expect(row.extension).toBe("png");
  });
});
