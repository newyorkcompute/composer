/**
 * Songs name their audio files relative to their own folder, so a window's asset addresses say
 * whose folder is meant. The page finds its host in its own address.
 */
const HOST_PARAMETER = "assets";

/** The first window's address stays as short as when there was only one. */
export const DEFAULT_ASSET_HOST = "local";

export function assetHost(windowNumber: number): string {
  return windowNumber === 1 ? DEFAULT_ASSET_HOST : `window-${windowNumber}`;
}

export function pageQuery(windowNumber: number): Record<string, string> {
  return windowNumber === 1 ? {} : { [HOST_PARAMETER]: assetHost(windowNumber) };
}

export function assetHostOfPage(search: string): string {
  return new URLSearchParams(search).get(HOST_PARAMETER) ?? DEFAULT_ASSET_HOST;
}

export function assetUrl(host: string, assetPath: string): string {
  return `composer-asset://${host}/${assetPath.split("/").map(encodeURIComponent).join("/")}`;
}
