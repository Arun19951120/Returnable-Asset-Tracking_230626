import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Hostinger's build sandbox blocks loopback TCP, so Turbopack's default
    // child-process PostCSS workers can't connect back. Run them in-process.
    turbopackPluginRuntimeStrategy: "workerThreads",
  },
};

export default nextConfig;
