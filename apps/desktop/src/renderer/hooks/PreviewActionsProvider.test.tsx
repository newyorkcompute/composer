// @vitest-environment jsdom
import "../../test/setup-react";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  PreviewActionsProvider,
  usePreviewActions,
} from "./PreviewActionsProvider";
import {
  clearPendingPreviewAssets,
  registerPendingPreviewAsset,
} from "@/lib/music/pending-preview-assets";

const dispatch = vi.fn();
let projectGeneration = 2;

vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStore: () => ({
    store: {
      committed: { id: "project-1" },
      preview: {
        activeTakeId: "take-1",
        takes: [{ id: "take-1", name: "Take", patches: [] }],
      },
    },
    dispatch,
    projectGeneration,
  }),
}));

function Consumer({ label }: { label: string }) {
  const { applyPreview, rejectPreview, controlsDisabled } = usePreviewActions();
  return (
    <div>
      <span>{label}</span>
      <button type="button" onClick={applyPreview}>
        {label}-apply
      </button>
      <button type="button" onClick={() => void rejectPreview()}>
        {label}-reject
      </button>
      <span data-testid={`${label}-disabled`}>{String(controlsDisabled)}</span>
    </div>
  );
}

describe("PreviewActionsProvider", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    projectGeneration = 2;
    dispatch.mockReset();
    clearPendingPreviewAssets();
    Object.assign(globalThis.window, {
      composer: {
        projects: {
          syncPreviewManifest: vi.fn().mockResolvedValue(undefined),
          clearPreviewManifest: vi.fn().mockResolvedValue(undefined),
          rejectPreviewManifest: vi
            .fn()
            .mockResolvedValue({ deleted: [], failures: [] }),
        },
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shares one preview action context across dual consumers", async () => {
    render(
      <PreviewActionsProvider>
        <Consumer label="banner" />
        <Consumer label="chat" />
      </PreviewActionsProvider>,
    );

    registerPendingPreviewAsset("assets/shared.wav", 2);
    await act(async () => {
      vi.advanceTimersByTime(350);
    });

    expect(window.composer.projects.syncPreviewManifest).toHaveBeenCalledOnce();
    expect(window.composer.projects.syncPreviewManifest).toHaveBeenCalledWith(
      {
        projectId: "project-1",
        projectGeneration: 2,
        assets: ["assets/shared.wav"],
      },
      expect.any(Number),
    );

    await act(async () => {
      screen.getByRole("button", { name: "banner-apply" }).click();
      screen.getByRole("button", { name: "chat-apply" }).click();
    });
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  it("filters manifest sync to the current generation only", async () => {
    render(
      <PreviewActionsProvider>
        <Consumer label="banner" />
      </PreviewActionsProvider>,
    );

    registerPendingPreviewAsset("assets/current.wav", 2);
    registerPendingPreviewAsset("assets/old.wav", 1);
    await act(async () => {
      vi.advanceTimersByTime(350);
    });

    expect(window.composer.projects.syncPreviewManifest).toHaveBeenCalledWith(
      expect.objectContaining({
        projectGeneration: 2,
        assets: ["assets/current.wav"],
      }),
      expect.any(Number),
    );
  });

  it("does not write a stale nonempty manifest after apply clears with a higher token", async () => {
    render(
      <PreviewActionsProvider>
        <Consumer label="banner" />
      </PreviewActionsProvider>,
    );

    registerPendingPreviewAsset("assets/race.wav", 2);
    await act(async () => {
      vi.advanceTimersByTime(100);
    });
    expect(window.composer.projects.syncPreviewManifest).not.toHaveBeenCalled();

    await act(async () => {
      screen.getByRole("button", { name: "banner-apply" }).click();
    });
    await act(async () => {
      vi.advanceTimersByTime(350);
    });

    expect(window.composer.projects.syncPreviewManifest).not.toHaveBeenCalled();
    expect(window.composer.projects.clearPreviewManifest).toHaveBeenCalled();
    const clearTokens = vi
      .mocked(window.composer.projects.clearPreviewManifest)
      .mock.calls.map(([token]) => token as number);
    expect(Math.max(...clearTokens)).toBeGreaterThan(0);
  });
});
