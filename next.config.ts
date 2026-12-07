import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // The reset link carries a secret token in its address, so keep it out of any Referer header.
  async headers() {
    return [{ source: "/auth/reset", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] }];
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
