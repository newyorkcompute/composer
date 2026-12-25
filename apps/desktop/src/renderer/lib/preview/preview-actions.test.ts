// @vitest-environment jsdom
import "../../../test/setup-react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  commitStagedEdits,
  discardActivePreview,
  rejectPreviewTransaction,
} from "./preview-actions";
import { createInitialStore, projectReducer } from "@composer/song";
import {
  clearPendingPreviewAssets,
  getPendingPreviewAssetsSnapshot,
  registerPendingPreviewAsset,
} from "@/lib/music/pending-preview-assets";

describe("preview actions", () => {
  beforeEach(() => {
    clearPendingPreviewAssets();
    Object.assign(globalThis.window, {
      composer: {
        projects: {
          clearPreviewManifest: vi.fn().mockResolvedValue(undefined),
          rejectPreviewManifest: vi
            .fn()
            .mockResolvedValue({ deleted: [], failures: [] }),
        },
        files: {
          deleteStagedAsset: vi.fn().mockResolvedValue(undefined),
        },
      },
    });
  });

  it("commits before clearing registry and manifest", () => {
    let state = createInitialStore();
    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [{ id: "take-1", name: "Take", patches: [] }],
        activeTakeId: "take-1",
      },
    });
    const order: string[] = [];
    const dispatch = vi.fn(() => {
      order.push("dispatch");
    });
    registerPendingPreviewAsset("assets/take.wav", 1);

    commitStagedEdits(state, dispatch);

    expect(order).toEqual(["dispatch"]);
    expect(getPendingPreviewAssetsSnapshot()).toEqual([]);
    expect(window.composer.projects.clearPreviewManifest).toHaveBeenCalledOnce();
  });

  it("rejects preview assets for the current generation only", async () => {
    registerPendingPreviewAsset("assets/current.wav", 2);
    registerPendingPreviewAsset("assets/old.wav", 1);
    vi.mocked(window.composer.projects.rejectPreviewManifest).mockResolvedValue({
      deleted: ["assets/current.wav"],
      failures: [],
    });
    const dispatch = vi.fn();

    const result = await rejectPreviewTransaction(dispatch, 2);

    expect(dispatch).toHaveBeenCalledWith({ type: "REJECT_PREVIEW" });
    expect(result.cleanupFailures).toEqual([]);
    expect(getPendingPreviewAssetsSnapshot()).toEqual([
      { assetPath: "assets/old.wav", projectGeneration: 1 },
    ]);
  });

  it("avoids double manifest rejection when main already discarded preview", async () => {
    registerPendingPreviewAsset("assets/current.wav", 2);
    const dispatch = vi.fn();

    await discardActivePreview(dispatch, 2, { manifestAlreadyRejected: true });

    expect(dispatch).toHaveBeenCalledWith({ type: "REJECT_PREVIEW" });
    expect(window.composer.projects.rejectPreviewManifest).not.toHaveBeenCalled();
    expect(getPendingPreviewAssetsSnapshot()).toEqual([]);
  });

  it("cleans staged assets in parallel while preserving per-asset failures", async () => {
    registerPendingPreviewAsset("assets/a.wav", 2);
    registerPendingPreviewAsset("assets/b.wav", 2);
    vi.mocked(window.composer.projects.rejectPreviewManifest).mockResolvedValue({
      deleted: [],
      failures: [],
    });
    vi.mocked(window.composer.files.deleteStagedAsset)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("locked"));
    const dispatch = vi.fn();

    const result = await rejectPreviewTransaction(dispatch, 2);

    expect(result.cleanupFailures).toEqual(["assets/b.wav"]);
    expect(window.composer.files.deleteStagedAsset).toHaveBeenCalledTimes(2);
  });
});
