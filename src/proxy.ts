import { NextResponse, type NextRequest } from "next/server";
import { client } from "@/server/db";

/**
 * Sets the Content-Security-Policy per request.
 *
 * It cannot live in next.config.ts: those headers are frozen at build time, but
 * the object-storage endpoint is runtime configuration (an environment
 * variable, or a value an operator saves in the admin panel). Browsers talk to
 * the bucket directly, so its origin must be in `img-src` and `connect-src`.
 */

const DEFAULT_ORIGINS = ["https://*.r2.cloudflarestorage.com"];
const CACHE_MS = 30_000;

let cache: { at: number; origins: string[] } | null = null;

function originsFor(endpoint: string, pathStyle: boolean): string[] {
  try {
    const url = new URL(endpoint);
    const out = [url.origin];
    const isIp = /^[\d.]+$/.test(url.hostname) || url.hostname.includes(":");
    const local = url.hostname === "localhost" || !url.hostname.includes(".");
    // Virtual-hosted-style URLs put the bucket in the subdomain.
    if (!pathStyle && !isIp && !local) {
      out.push(`${url.protocol}//*.${url.host}`);
    }
    return out;
  } catch {
    return [];
  }
}

async function storageOrigins(): Promise<string[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.origins;

  const origins = new Set<string>();
  const envEndpoint =
    process.env.R2_ENDPOINT ||
    (process.env.R2_ACCOUNT_ID
      ? `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
      : "");
  const envPathStyle = process.env.S3_FORCE_PATH_STYLE === "true";
  if (envEndpoint) {
    originsFor(envEndpoint, envPathStyle).forEach((o) => origins.add(o));
  }

  try {
    const rows = await client`
      select value->>'endpoint' as endpoint,
             (value->>'forcePathStyle')::boolean as path_style
      from platform_setting where key = 'storage' limit 1`;
    const row = rows[0];
    if (row?.endpoint) {
      originsFor(row.endpoint as string, Boolean(row.path_style)).forEach((o) =>
        origins.add(o),
      );
    }
  } catch {
    // Table missing or database briefly unreachable: keep what the
    // environment gave us rather than failing the page.
  }

  const list = origins.size ? [...origins] : DEFAULT_ORIGINS;
  cache = { at: Date.now(), origins: list };
  return list;
}

export async function proxy(request: NextRequest) {
  const storage = (await storageOrigins()).join(" ");
  const csp = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${storage}`,
    "font-src 'self' data:",
    `connect-src 'self' ${storage}`,
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");

  const response = NextResponse.next({ request });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|api/storage/local|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
