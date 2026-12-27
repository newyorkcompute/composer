/** Where to go after signing in. Only a path on this site, so a link can't send people elsewhere. */
export function safeNextPath(next: unknown): string {
  if (typeof next !== "string" || !next.startsWith("/")) return "/account";
  // Browsers read "//evil.example" and "/\evil.example" as another site.
  const url = new URL(next, "https://composer.invalid");
  // The path of "/.//evil.example" is "//evil.example", so what comes out needs the same check.
  const isOurs = url.origin === "https://composer.invalid" && !url.pathname.startsWith("//");
  return isOurs ? url.pathname + url.search : "/account";
}

export const signInPath = (next: string) => `/sign-in?next=${encodeURIComponent(next)}` as const;
