// @vitest-environment jsdom
import "../../../test/setup-react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createGenerationCompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import { DEMO_PROJECT } from "@/lib/project/demo";
import { createInitialStore } from "@/lib/project/store";
import { placeGeneratedAudioPreview } from "./generated-audio-preview";

const REQUEST_ID = "00000000-0000-4000-8000-000000000001";

vi.mock("@/lib/editor/drop-import-audio", () => ({
  loadAudioDurationBeats: vi.fn().mockResolvedValue(8),
}));

describe("placeGeneratedAudioPreview", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("respects maxDurationBeats for prompt-based generations", async () => {
    const dispatch = vi.fn();
    const deps = {
      getStore: () => createInitialStore(DEMO_PROJECT),
      dispatch,
      getProjectGeneration: () => 0,
    };

    const result = await placeGeneratedAudioPreview(
      {
        imported: {
          assetPath: "assets/generated.mp3",
          url: "composer-asset://generated.mp3",
          name: "generated.mp3",
          generationSuccess: {
            clientRequestId: REQUEST_ID,
            generationMode: "prompt",
            providerPrompt: "Warm pad",
            providerRequestId: "req-123",
          },
        },
        clipName: "Warm pad",
        userPrompt: "Warm pad",
        providerPrompt: "Warm pad enriched",
        musicLengthMs: 5000,
        barRange: { startBar: 0, endBar: 4 },
        maxDurationBeats: 4,
        description: "Prompt layer",
      },
      deps,
    );

    expect(result.clip.durationBeats).toBe(4);
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "START_PREVIEW" }),
    );
  });

  it("stores composition plan provenance for plan-based generations", async () => {
    const dispatch = vi.fn();
    const deps = {
      getStore: () => createInitialStore(DEMO_PROJECT),
      dispatch,
      getProjectGeneration: () => 0,
    };
    const plan = createGenerationCompositionPlan([
      {
        text: "[Intro]",
        durationMs: 5000,
        positiveStyles: ["ambient"],
        negativeStyles: [],
      },
    ]);

    const result = await placeGeneratedAudioPreview(
      {
        imported: {
          assetPath: "assets/generated.mp3",
          url: "composer-asset://generated.mp3",
          name: "generated.mp3",
          generationSuccess: {
            clientRequestId: REQUEST_ID,
            generationMode: "compositionPlan",
            submittedCompositionPlan: plan,
            providerRequestId: "req-123",
          },
        },
        clipName: "Intro",
        userPrompt: "Composition plan: Intro",
        compositionPlan: plan,
        musicLengthMs: 5000,
        barRange: { startBar: 0, endBar: 4 },
        description: "ElevenLabs Music v2 composition",
      },
      deps,
    );

    expect(result.clip.generationMetadata?.submittedCompositionPlan).toEqual(plan);
  });
});
