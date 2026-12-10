import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Media uploads pass through proxy.ts; the largest allowed (video) is 250 MB.
    proxyClientMaxBodySize: "260mb",
  },
};

export default nextConfig;
