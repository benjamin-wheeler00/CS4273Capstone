import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  output: 'standalone',
  // Pin the project root so a stray lockfile in a parent directory can't
  // change where the standalone server.js is written
  outputFileTracingRoot: __dirname,
};

export default nextConfig;
