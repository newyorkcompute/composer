// @vitest-environment jsdom
import "../../../test/setup-react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createGenerationCompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import { DEMO_PROJECT } from "@/lib/project/demo";
import { createInitialStore } from "@/lib/project/store";
import { generateAudioPreviewFromCompositionPlan } from "./composition-plan-generation";

const REQUEST_ID = "00000000-0000-4000-8000-000000000001";
const invokeMusicGenerate = vi.fn();

vi.mock("@/lib/music/music-ipc", () => ({
  invokeMusicGenerate: (...args: unknown[]) => invokeMusicGenerate(...args),
  isMusicCancelledError: () => false,
  MusicGenerationError: class extends Error {},
}));

vi.mock("@/lib/editor/drop-import-audio", () => ({
  loadAudioDurationBeats: vi.fn().mockResolvedValue(16),
}));

function installComposerMock(): void {
  globalThis.window = {
    composer: {
      files: {
        deleteStagedAsset: vi.fn().mockResolvedValue(undefined),
      },
    },
  } as unknown as Window & typeof globalThis;
}

describe("generateAudioPreviewFromCompositionPlan", () => {
  beforeEach(() => {
    installComposerMock();
    invokeMusicGenerate.mockReset();
  });

  it("generates from the exact plan without forceInstrumental", async () => {
    const plan = createGenerationCompositionPlan([
      {
        text: "[Intro]",
        durationMs: 5000,
        positiveStyles: ["ambient"],
        negativeStyles: [],
      },
    ]);
    invokeMusicGenerate.mockResolvedValue({
      assetPath: "assets/generated.mp3",
      url: "composer-asset://generated.mp3",
      generationSuccess: {
        clientRequestId: REQUEST_ID,
        generationMode: "compositionPlan",
        submittedCompositionPlan: plan,
        providerRequestId: "req-123",
      },
    });

    const dispatch = vi.fn();
    const deps = {
      getStore: () => createInitialStore(DEMO_PROJECT),
      dispatch,
      getProjectGeneration: () => 0,
    };

    const result = await generateAudioPreviewFromCompositionPlan(
      { compositionPlan: plan, startBar: 0 },
      deps,
    );

    expect(invokeMusicGenerate).toHaveBeenCalledWith({
      compositionPlan: plan,
      projectGeneration: 0,
    });
    expect(JSON.stringify(invokeMusicGenerate.mock.calls[0]?.[0])).not.toContain(
      "forceInstrumental",
    );
    expect(result.status).toBe("preview-created");
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "START_PREVIEW" }),
    );
  });
});
