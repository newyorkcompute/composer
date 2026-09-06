/** Staged asset paths belonging to the active (unapplied) audio preview. */
const pendingPreviewAssets = new Set<string>();

export function takePendingPreviewAssets(): string[] {
  const assets = [...pendingPreviewAssets];
  pendingPreviewAssets.clear();
  return assets;
}

export function clearPendingPreviewAssets(): void {
  pendingPreviewAssets.clear();
}

export function registerPendingPreviewAsset(assetPath: string): void {
  pendingPreviewAssets.add(assetPath);
}
