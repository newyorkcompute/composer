import type { NextConfig } from "next";

/** No other site may show ours in a frame, where it could trick people into clicking "Allow". */
const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  typedRoutes: true,
  transpilePackages: ["@composer/ui"],
  poweredByHeader: false,
  // AVIF first: the pictures of the app are the slowest part of the home page on a phone.
  images: { formats: ["image/avif", "image/webp"] },
  headers: async () => [{ source: "/:path*", headers: SECURITY_HEADERS }],
  // Where people's pages were until January 2027. Links to them are out there.
  redirects: async () => [
    { source: "/people/:handle([a-z0-9-]+)", destination: "/:handle", permanent: true },
    { source: "/people/:handle([a-z0-9-]+)/picture", destination: "/:handle/picture", permanent: true },
  ],
  // The pictures for links to a profile and to a song read these themselves.
  outputFileTracingIncludes: {
    "/[[]handle[]]/picture": ["./components/songs/profile-covers/*.png"],
    "/songs/[[]id[]]/picture": ["./components/songs/link-picture-fonts/*.ttf", "../../packages/ui/src/song-covers/*.jpg"],
  },
  // Known to the browser too. BotID only exists on Vercel, and elsewhere its script would block the form.
  env: { ON_VERCEL: process.env.VERCEL ?? "" },
  // Our own AGENTS.md in this folder says where to read Next's documentation.
  agentRules: false,
  // People send a picture and a cover together, each already shrunk.
  experimental: { agentUpgrade: false, serverActions: { bodySizeLimit: "2mb" } },
};

export default nextConfig;
