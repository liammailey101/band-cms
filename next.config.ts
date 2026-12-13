import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // ffmpeg makes web copies of WAV and FLAC uploads (src/media/audio-copy.ts): its binary is loaded at run time, not bundled.
  serverExternalPackages: ["ffmpeg-static"],
  // Only the routes that upload media carry it.
  outputFileTracingIncludes: { "/admin/[workspace]/artists/[artist]/media/**": ["./node_modules/ffmpeg-static/ffmpeg*"] },
  experimental: {
    // Media uploads pass through proxy.ts; the largest allowed (video) is 250 MB.
    proxyClientMaxBodySize: "260mb",
  },
};

export default nextConfig;
