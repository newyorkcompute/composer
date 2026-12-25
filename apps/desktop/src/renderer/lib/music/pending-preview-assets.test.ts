import { describe, expect, it, vi } from "vitest";

import {
  clearPendingPreviewAssets,
  getPendingPreviewAssetsSnapshot,
  registerPendingPreviewAsset,
  subscribePendingPreviewAssets,
  takePendingPreviewAssetsForGeneration,
} from "./pending-preview-assets";

describe("pending preview asset registry", () => {
  it("tracks generation per asset and notifies subscribers", () => {
    clearPendingPreviewAssets();
    const listener = vi.fn();
    const unsubscribe = subscribePendingPreviewAssets(listener);

    registerPendingPreviewAsset("assets/a.wav", 1);
    expect(listener).toHaveBeenCalledOnce();
    expect(getPendingPreviewAssetsSnapshot()).toEqual([
      { assetPath: "assets/a.wav", projectGeneration: 1 },
    ]);

    registerPendingPreviewAsset("assets/b.wav", 2);
    expect(takePendingPreviewAssetsForGeneration(1)).toEqual([
      { assetPath: "assets/a.wav", projectGeneration: 1 },
    ]);
    expect(getPendingPreviewAssetsSnapshot()).toEqual([
      { assetPath: "assets/b.wav", projectGeneration: 2 },
    ]);

    unsubscribe();
    clearPendingPreviewAssets();
  });
});
