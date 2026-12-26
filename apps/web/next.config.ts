import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  typedRoutes: true,
  transpilePackages: ["@composer/ui"],
  poweredByHeader: false,
  // The repository's own AGENTS.md says where to read Next's documentation.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
