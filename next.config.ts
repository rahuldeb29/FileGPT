import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source:
          "/rust/:engine(image|compression|mask|pdf|structure|history)-:hash([a-f0-9]{64}).wasm",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
          { key: "Content-Type", value: "application/wasm" },
        ],
      },
    ];
  },
  cacheComponents: true,

  partialPrefetching: true,
  // All processing is client-side; no image optimisation server is needed.
  images: { unoptimized: true },
  // This repo sits inside a folder with an unrelated lockfile; pin the workspace root.
  turbopack: { root: process.cwd() },
  outputFileTracingRoot: process.cwd(),
};

export default nextConfig;
