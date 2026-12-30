import { describe, expect, it } from "vitest";
import { createGenerationCompositionPlan } from "@composer/song/composition-plan";
import { DEFAULT_AUDIO_CLIP_FIELDS, type AudioClip } from "@composer/song";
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
      tempoBpm: 120,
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

  it("keeps the clip in time when it starts between two milliseconds", () => {
    const result = buildInpaintTake({
      sourceClip: clip,
      imported: {
        name: "inpaint.wav",
        assetPath: "assets/inpaint.wav",
        url: "composer-asset://assets/inpaint.wav",
        generationSuccess: {
          clientRequestId: REQUEST_ID,
          generationMode: "inpaint",
          submittedCompositionPlan: createGenerationCompositionPlan([
            { text: "[Edit]", durationMs: 4000, positiveStyles: [], negativeStyles: [] },
          ]),
          providerSongId: "new-song",
        },
      },
      userPrompt: "Warmer tone",
      barRange: { startBar: 2, endBar: 4 },
      // Four beats at 90 BPM are 2666.67 ms.
      sourceWindowMs: { startMs: 2_666, endMs: 13_333 },
      tempoBpm: 90,
      sourceProviderSongId: "stored-song",
    });

    const startMs = result.sourceOffsetBeats * (60_000 / 90);
    expect(startMs).toBeCloseTo(2 / 3, 6);
  });
});
