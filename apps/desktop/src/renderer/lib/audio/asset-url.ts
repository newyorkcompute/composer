import { assetHostOfPage, assetUrl as assetUrlOn } from "../../../shared/asset-host";

/**
 * Build a composer-asset:// URL for a project-relative asset path.
 * Does not expose filesystem paths.
 */
export function assetUrl(assetPath: string): string {
  if (!assetPath.startsWith("assets/")) return assetPath;
  // The audio code's tests have no page.
  return assetUrlOn(assetHostOfPage(globalThis.location?.search ?? ""), assetPath);
}
