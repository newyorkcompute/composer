import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  typedRoutes: true,
  transpilePackages: ["@composer/ui"],
  poweredByHeader: false,
  // Known to the browser too. BotID only exists on Vercel, and elsewhere its script would block the form.
  env: { ON_VERCEL: process.env.VERCEL ?? "" },
  // The repository's own AGENTS.md says where to read Next's documentation.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
