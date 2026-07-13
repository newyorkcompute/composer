/**
 * Build a composer-asset:// URL for a project-relative asset path.
 * Does not expose filesystem paths.
 */
export function assetUrl(assetPath: string): string {
  if (!assetPath.startsWith("assets/")) return assetPath;
  return `composer-asset://local/${assetPath
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;
}
