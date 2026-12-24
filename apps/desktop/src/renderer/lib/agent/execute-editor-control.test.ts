import { beforeEach, describe, expect, it, vi } from "vitest";

import { createInitialStore } from "@composer/song";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { executeEditorControl } from "./execute-editor-control";

describe("executeEditorControl", () => {
  const dispatch = vi.fn();
  const rejectPreviewManifest = vi.fn();
  const clearPreviewManifest = vi.fn();

  beforeEach(() => {
    dispatch.mockReset();
    rejectPreviewManifest.mockReset();
    clearPreviewManifest.mockReset();
    rejectPreviewManifest.mockResolvedValue({ deleted: [], failures: [] });
    clearPreviewManifest.mockResolvedValue(undefined);
    Object.assign(globalThis, {
      window: {
        composer: {
          projects: { rejectPreviewManifest, clearPreviewManifest },
          files: { deleteStagedAsset: vi.fn() },
        },
      },
    });
  });

  it("reads the open project through the chat tool", async () => {
    const result = await executeEditorControl(
      "getProjectOverview",
      {},
      deps(createInitialStore()),
    );
    expect(result.tempo).toEqual(expect.any(Number));
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("applies and rejects the active preview", async () => {
    const store = createInitialStore();
    store.preview = {
      takes: [{ id: "take-1", name: "Take", patches: [] }],
      activeTakeId: "take-1",
    };

    await expect(
      executeEditorControl("applyPreview", {}, deps(store)),
    ).resolves.toEqual({ ok: true, status: "applied" });
    expect(dispatch).toHaveBeenCalledWith({ type: "APPLY_PREVIEW" });

    dispatch.mockClear();
    store.preview = {
      takes: [{ id: "take-2", name: "Take", patches: [] }],
      activeTakeId: "take-2",
    };
    await expect(
      executeEditorControl("rejectPreview", {}, deps(store)),
    ).resolves.toMatchObject({ ok: true, status: "rejected" });
    expect(dispatch).toHaveBeenCalledWith({ type: "REJECT_PREVIEW" });
    expect(rejectPreviewManifest).toHaveBeenCalledOnce();
  });

  it("reports when there is no preview", async () => {
    const store = createInitialStore();
    await expect(
      executeEditorControl("applyPreview", {}, deps(store)),
    ).resolves.toEqual({ ok: false, error: "No preview to apply." });
    await expect(
      executeEditorControl("rejectPreview", {}, deps(store)),
    ).resolves.toEqual({ ok: false, error: "No preview to reject." });
    expect(dispatch).not.toHaveBeenCalled();
  });

  function deps(store: ReturnType<typeof createInitialStore>): ChatToolDeps {
    return {
      getStore: () => store,
      dispatch,
      getProjectGeneration: () => 4,
    };
  }
});
