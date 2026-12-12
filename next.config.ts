import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,

  partialPrefetching: true,
  // All processing is client-side; no image optimisation server is needed.
  images: { unoptimized: true },
  // This repo sits inside a folder with an unrelated lockfile; pin the workspace root.
  turbopack: { root: process.cwd() },
  outputFileTracingRoot: process.cwd(),
};

export default nextConfig;
