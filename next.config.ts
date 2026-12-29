import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

// The Content-Security-Policy is set per request in src/proxy.ts: the storage
// origin is runtime configuration and next.config.ts headers are fixed at build.

const securityHeaders = [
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
