// @vitest-environment jsdom
import "../../../test/setup-react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  applyPreviewTransaction,
  buildApplyPreflightError,
  discardActivePreview,
  discardActivePreviewInRenderer,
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

  it("dispatches apply before clearing registry and manifest", () => {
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

    applyPreviewTransaction(state, dispatch);

    expect(order).toEqual(["dispatch"]);
    expect(getPendingPreviewAssetsSnapshot()).toEqual([]);
    expect(window.composer.projects.clearPreviewManifest).toHaveBeenCalledOnce();
  });

  it("keeps preview assets when preflight fails", () => {
    let state = createInitialStore();
    state = {
      ...state,
      committed: { ...state.committed, sections: [] },
    };
    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [
          {
            id: "take-1",
            name: "Take",
            patches: [],
            commitOnlyPatches: [
              {
                type: "addSection",
                section: {
                  id: "sec-1",
                  name: "Verse",
                  startBar: 0,
                  endBar: 8,
                },
              },
            ],
          },
        ],
        activeTakeId: "take-1",
      },
    });
    state = projectReducer(state, {
      type: "ADD_SECTION",
      section: {
        id: "sec-existing",
        name: "Existing",
        startBar: 0,
        endBar: 4,
      },
    });
    registerPendingPreviewAsset("assets/conflict.wav", 1);
    const dispatch = vi.fn();

    expect(applyPreviewTransaction(state, dispatch)).toBe(false);
    expect(dispatch).not.toHaveBeenCalled();
    expect(getPendingPreviewAssetsSnapshot()).toEqual([
      { assetPath: "assets/conflict.wav", projectGeneration: 1 },
    ]);
    expect(buildApplyPreflightError().kind).toBe("apply-preflight");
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

  it("preserves staged assets until apply succeeds", () => {
    let state = createInitialStore();
    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [{ id: "take-1", name: "Take", patches: [] }],
        activeTakeId: "take-1",
      },
    });
    registerPendingPreviewAsset("assets/crash.wav", 1);
    const dispatch = vi.fn();

    expect(applyPreviewTransaction(state, dispatch)).toBe(true);
    expect(getPendingPreviewAssetsSnapshot()).toEqual([]);
    expect(window.composer.projects.clearPreviewManifest).toHaveBeenCalledOnce();
  });

  it("avoids double manifest rejection when main already discarded preview", async () => {
    registerPendingPreviewAsset("assets/current.wav", 2);
    const dispatch = vi.fn();

    await discardActivePreview(dispatch, 2, { manifestAlreadyRejected: true });

    expect(dispatch).toHaveBeenCalledWith({ type: "REJECT_PREVIEW" });
    expect(window.composer.projects.rejectPreviewManifest).not.toHaveBeenCalled();
    expect(getPendingPreviewAssetsSnapshot()).toEqual([]);
  });

  it("clears renderer registry without touching main when using in-renderer discard", () => {
    registerPendingPreviewAsset("assets/current.wav", 2);
    const dispatch = vi.fn();

    discardActivePreviewInRenderer(dispatch);

    expect(dispatch).toHaveBeenCalledWith({ type: "REJECT_PREVIEW" });
    expect(getPendingPreviewAssetsSnapshot()).toEqual([]);
    expect(window.composer.projects.clearPreviewManifest).toHaveBeenCalledOnce();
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
