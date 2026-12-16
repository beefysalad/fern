import type { NextConfig } from "next";

// Every route: no framing, no MIME sniffing, and only the origin in the Referer on cross-site requests.
const globalSecurityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // The reset link carries a secret token in its address, so keep it out of any Referer header.
  async headers() {
    return [
      // First: for a repeated header the last matching rule wins, so the specific rules below can override these.
      { source: "/:path*", headers: globalSecurityHeaders },
      { source: "/auth/reset", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
      {
        source: "/passwords/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
      // The consent page must not be framed: a page that frames it could trick a click on Allow.
      {
        source: "/oauth/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
      // The service worker: always fetched fresh so an update reaches everyone, and allowed to load only itself.
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
  // The Inbox became Pages.
  async redirects() {
    return [{ source: "/inbox/:path*", destination: "/pages", permanent: true }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
