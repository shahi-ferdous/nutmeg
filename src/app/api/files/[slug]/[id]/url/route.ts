import { getMembershipBySlug } from "@/server/auth-guard";
import { createDownloadUrl } from "@/server/services/storage";

/**
 * JSON variant of the redirect, for the file-manager preview and downloads.
 *
 * Returns a fresh short-lived URL on every call. Nothing here is cached: the
 * database stores the object key, never a presigned URL.
 */
export async function GET(
  _request: Request,
  ctx: RouteContext<"/api/files/[slug]/[id]/url">,
) {
  const { slug, id } = await ctx.params;

  const membership = await getMembershipBySlug(slug);
  if (!membership) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  try {
    const signed = await createDownloadUrl(membership, id);
    if (!signed) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }

    return Response.json(
      { url: signed.url, expiresInSeconds: signed.expiresInSeconds },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === "NOT_READY") {
      return Response.json(
        { error: "That file is still being processed." },
        { status: 409 },
      );
    }
    return Response.json({ error: "Storage unavailable" }, { status: 503 });
  }
}
