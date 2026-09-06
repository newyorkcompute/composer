export type PendingPreviewAsset = {
  assetPath: string;
  projectGeneration: number;
};

const pendingPreviewAssets = new Map<string, PendingPreviewAsset>();
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function getPendingPreviewAssetsSnapshot(): readonly PendingPreviewAsset[] {
  return [...pendingPreviewAssets.values()];
}

export function subscribePendingPreviewAssets(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function takePendingPreviewAssetsForGeneration(
  projectGeneration: number,
): PendingPreviewAsset[] {
  const assets = [...pendingPreviewAssets.values()].filter(
    (asset) => asset.projectGeneration === projectGeneration,
  );
  for (const asset of assets) {
    pendingPreviewAssets.delete(asset.assetPath);
  }
  if (assets.length > 0) notify();
  return assets;
}

/** @deprecated Use takePendingPreviewAssetsForGeneration */
export const takePendingPreviewAssets = takePendingPreviewAssetsForGeneration;

export function getPendingPreviewAssetsForGeneration(
  projectGeneration: number,
): readonly PendingPreviewAsset[] {
  return [...pendingPreviewAssets.values()].filter(
    (asset) => asset.projectGeneration === projectGeneration,
  );
}

export function clearPendingPreviewAssets(): void {
  if (pendingPreviewAssets.size === 0) return;
  pendingPreviewAssets.clear();
  notify();
}

export function registerPendingPreviewAsset(
  assetPath: string,
  projectGeneration: number,
): void {
  pendingPreviewAssets.set(assetPath, { assetPath, projectGeneration });
  notify();
}
