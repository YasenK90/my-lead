import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Chromium reaches the dev server via 127.0.0.1, which Next 16 otherwise
  // treats as a foreign origin and blocks dev resources (HMR), stalling hydration.
  allowedDevOrigins: ["127.0.0.1"],
};

export default nextConfig;
