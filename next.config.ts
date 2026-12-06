import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The repo may sit inside a folder with its own lockfile; build from here.
  turbopack: { root: __dirname },
};

export default nextConfig;
