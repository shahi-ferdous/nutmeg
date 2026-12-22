import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

/**
 * The R2 origin the browser talks to directly.
 *
 * Uploads use a presigned PUT (`connect-src`) and reads follow a 307 to a
 * presigned GET, which the browser then loads as an image (`img-src`). Both
 * must name the bucket origin, otherwise the bytes are blocked by CSP.
 */
function r2ImageOrigin(): string {
  const explicit = process.env.R2_ENDPOINT;
  if (explicit) {
    try {
      return new URL(explicit).origin;
    } catch {
      // fall through to the wildcard below
    }
  }
  return "https://*.r2.cloudflarestorage.com";
}

const r2 = r2ImageOrigin();

/**
 * Content-Security-Policy.
 *
 * Tightening `script-src` with a nonce is tracked as a hardening task.
 */
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${r2}`,
  "font-src 'self' data:",
  `connect-src 'self' ${r2}`,
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
  },
  ...(isProd
    ? [
        {
          key: "Strict-Transport-Security",
          value: "max-age=63072000; includeSubDomains; preload",
        },
      ]
    : []),
];

const nextConfig: NextConfig = {
  output: "standalone",
  experimental: {
    authInterrupts: true,
  },
  serverExternalPackages: ["postgres"],
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      {
        // Never index the operator panel.
        //
        // Note on caching: for App Router pages Next.js sets Cache-Control
        // itself (`no-cache, must-revalidate` for dynamic routes), so the value
        // below only affects non-page responses under /admin. `Cache-Control:
        // no-store` is enforced at the edge by Caddy — see the Caddyfile.
        source: "/admin/:path*",
        headers: [
          { key: "Cache-Control", value: "no-store, max-age=0" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      {
        source: "/admin",
        headers: [
          { key: "Cache-Control", value: "no-store, max-age=0" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
};

export default nextConfig;
