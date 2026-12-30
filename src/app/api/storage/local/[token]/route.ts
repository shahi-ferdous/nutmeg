import { Readable } from "node:stream";
import { verifyToken } from "@/server/crypto";
import { resolveStorageConfig } from "@/server/storage/config";
import {
  readStreamLocal,
  statLocal,
  writeLocalStream,
} from "@/server/storage/local";
import type { LocalTokenPayload } from "@/server/storage/r2";
import { contentDisposition, isInlineImageMime } from "@/server/storage/limits";

/**
 * File transfer for the "this server's disk" storage option.
 *
 * Authorisation is the signed, expiring token in the URL: the app mints it only
 * after checking membership (downloads) or reserving quota (uploads), exactly
 * like a presigned S3 URL. The token fixes the object key, the operation, the
 * content type and, for uploads, the exact byte length.
 */

export const dynamic = "force-dynamic";

async function localConfig() {
  const config = await resolveStorageConfig();
  return config?.kind === "local" ? config : null;
}

export async function PUT(
  request: Request,
  ctx: RouteContext<"/api/storage/local/[token]">,
) {
  const { token } = await ctx.params;
  const payload = verifyToken<LocalTokenPayload>(token);
  const config = await localConfig();
  if (!payload || payload.op !== "put" || !config || !payload.size) {
    return new Response("Not found", { status: 404 });
  }

  if (
    request.headers.get("content-type")?.split(";")[0].trim() !== payload.type
  ) {
    return new Response("Wrong content type", { status: 400 });
  }
  // The exact length is enforced while streaming below; this just rejects an
  // obviously wrong declaration early.
  const declared = request.headers.get("content-length");
  if (declared !== null && Number(declared) !== payload.size) {
    return new Response("Wrong content length", { status: 400 });
  }
  if (!request.body) return new Response("Empty body", { status: 400 });

  try {
    await writeLocalStream(
      config,
      payload.key,
      Readable.fromWeb(
        request.body as import("node:stream/web").ReadableStream,
      ),
      payload.size,
    );
  } catch (error) {
    const wrongSize = /size mismatch|too large/.test(
      String((error as Error)?.message),
    );
    return new Response(wrongSize ? "Wrong content length" : "Upload failed", {
      status: wrongSize ? 400 : 500,
    });
  }
  return new Response(null, { status: 200 });
}

export async function GET(
  _request: Request,
  ctx: RouteContext<"/api/storage/local/[token]">,
) {
  const { token } = await ctx.params;
  const payload = verifyToken<LocalTokenPayload>(token);
  const config = await localConfig();
  if (!payload || payload.op !== "get" || !config) {
    return new Response("Not found", { status: 404 });
  }

  const info = await statLocal(config, payload.key).catch(() => null);
  if (!info) return new Response("Not found", { status: 404 });

  const stream = Readable.toWeb(readStreamLocal(config, payload.key));
  return new Response(stream as ReadableStream, {
    headers: {
      "Content-Type": payload.type,
      "Content-Length": String(info.size),
      // Keys are never reused, so the bytes never change.
      "Cache-Control": "private, max-age=3600, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      // Images display in place; documents always download.
      "Content-Disposition": contentDisposition(
        isInlineImageMime(payload.type) ? "inline" : "attachment",
        payload.name ?? "file",
      ),
    },
  });
}
