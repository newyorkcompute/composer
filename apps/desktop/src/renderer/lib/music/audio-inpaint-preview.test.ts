import { describe, expect, it } from "vitest";
import { createGenerationCompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import { DEFAULT_AUDIO_CLIP_FIELDS, type AudioClip } from "@/lib/project";
import { buildInpaintTake } from "./audio-inpaint-preview";

const REQUEST_ID = "00000000-0000-4000-8000-000000000001";

const clip: AudioClip = {
  id: "clip-ai",
  trackId: "track",
  name: "AI Hook",
  startBeat: 8,
  durationBeats: 16,
  assetPath: "assets/original.mp3",
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
  sourceOffsetBeats: 4,
};

describe("buildInpaintTake", () => {
  it("starts at the clip's window and records full window provenance", () => {
    const plan = createGenerationCompositionPlan([
      {
        text: "[Edit] Warmer tone",
        durationMs: 4000,
        positiveStyles: ["warm"],
        negativeStyles: [],
      },
    ]);

    const result = buildInpaintTake({
      sourceClip: clip,
      imported: {
        name: "inpaint.mp3",
        assetPath: "assets/inpaint.mp3",
        url: "composer-asset://assets/inpaint.mp3",
        generationSuccess: {
          clientRequestId: REQUEST_ID,
          generationMode: "inpaint",
          submittedCompositionPlan: plan,
          providerSongId: "new-song",
          sourceProviderSongId: "stored-song",
        },
      },
      userPrompt: "Warmer tone",
      barRange: { startBar: 2, endBar: 4 },
      sourceWindowMs: { startMs: 2_000, endMs: 10_000 },
      compositionPlan: plan,
      sourceProviderSongId: "stored-song",
    });

    expect(result).toMatchObject({
      assetPath: "assets/inpaint.mp3",
      // ElevenLabs returns only the clip's window.
      sourceOffsetBeats: 0,
    });
    expect(result.generationMetadata).toMatchObject({
      musicLengthMs: 8000,
      generationMode: "inpaint",
      providerSongId: "new-song",
      sourceProviderSongId: "stored-song",
      submittedCompositionPlan: plan,
    });
  });
});
