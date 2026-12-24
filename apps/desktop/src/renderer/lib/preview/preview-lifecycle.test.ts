// @vitest-environment jsdom
import "../../../test/setup-react";
import { describe, expect, it, vi } from "vitest";

import { createInitialStore, projectReducer } from "@composer/song";
import {
  clearPendingPreviewAssets,
  getPendingPreviewAssetsSnapshot,
  registerPendingPreviewAsset,
} from "@/lib/music/pending-preview-assets";
import {
  handlePreviewDiscardedByMain,
  parsePreviewDiscardedByMainEvent,
} from "./preview-lifecycle";

describe("preview lifecycle", () => {
  it("validates preview discarded IPC payloads", () => {
    expect(parsePreviewDiscardedByMainEvent({ projectGeneration: 2 })).toEqual({
      projectGeneration: 2,
    });
    expect(() => parsePreviewDiscardedByMainEvent({ projectGeneration: 0 })).toThrow(
      /Invalid preview discarded event/i,
    );
  });

  it("clears in-memory preview for the matching generation only", () => {
    clearPendingPreviewAssets();
    Object.assign(globalThis.window, {
      composer: {
        projects: {
          clearPreviewManifest: vi.fn().mockResolvedValue(undefined),
        },
      },
    });

    let state = createInitialStore();
    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [{ id: "take-1", name: "Take", patches: [] }],
        activeTakeId: "take-1",
      },
    });
    registerPendingPreviewAsset("assets/staged.wav", 2);
    const dispatch = vi.fn((action) => {
      state = projectReducer(state, action);
    });

    expect(
      handlePreviewDiscardedByMain({ projectGeneration: 1 }, 2, dispatch),
    ).toBe(false);
    expect(state.preview).not.toBeNull();
    expect(getPendingPreviewAssetsSnapshot()).toHaveLength(1);

    expect(
      handlePreviewDiscardedByMain({ projectGeneration: 2 }, 2, dispatch),
    ).toBe(true);
    expect(state.preview).toBeNull();
    expect(getPendingPreviewAssetsSnapshot()).toEqual([]);
    expect(window.composer.projects.clearPreviewManifest).toHaveBeenCalledOnce();
  });
});
