import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  typedRoutes: true,
  poweredByHeader: false,
  // The repository's own AGENTS.md says where to read Next's documentation.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
