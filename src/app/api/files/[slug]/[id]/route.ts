import { getMembershipBySlug } from "@/server/auth-guard";
import {
  createDownloadUrl,
  getAttachmentForRead,
} from "@/server/services/storage";

/**
 * Membership-checked redirect to a short-lived presigned GET.
 *
 * The server authorises the request and mints a URL; the bytes travel straight
 * from R2 to the browser, so no image traffic passes through this process.
 *
 * The stable same-origin path is what gets stored in a task description, so no
 * presigned URL is ever persisted — every view re-signs.
 */
export async function GET(
  _request: Request,
  ctx: RouteContext<"/api/files/[slug]/[id]">,
) {
  const { slug, id } = await ctx.params;

  const membership = await getMembershipBySlug(slug);
  if (!membership) {
    return new Response("Not found", { status: 404 });
  }

  const file = await getAttachmentForRead(membership, id);
  if (!file || file.status !== "ready") {
    return new Response("Not found", { status: 404 });
  }

  try {
    const signed = await createDownloadUrl(membership, id);
    if (!signed) return new Response("Not found", { status: 404 });

    return new Response(null, {
      status: 307,
      headers: {
        Location: signed.url,
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch {
    return new Response("Storage unavailable", { status: 503 });
  }
}
