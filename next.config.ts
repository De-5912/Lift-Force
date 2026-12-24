import type { NextConfig } from "next";
const config: NextConfig = {
  agentRules: false,
  allowedDevOrigins: ["127.0.0.1"],
  poweredByHeader: false,
  // Next dev includes server action arguments in request logs. Marketplace
  // forms can carry private site addresses, verification notes and messages.
  logging: {
    incomingRequests: {
      ignore: [/^\/(?:dashboard|requirements|profiles|manpower)(?:[/?]|$)/],
    },
  },
  // Bundle the CommonJS -> ESM boundary in Admin's jwks-rsa dependency
  // for serverless runtimes with require(esm) disabled.
  transpilePackages: ["firebase-admin", "jwks-rsa", "jose"],
  experimental: { serverActions: { bodySizeLimit: "6mb" } },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};
export default config;
