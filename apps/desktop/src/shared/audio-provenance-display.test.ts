import { describe, expect, it } from "vitest";
import { buildAudioProvenanceDisplay } from "./audio-provenance-display";
import { createGenerationCompositionPlan } from "@composer/song/composition-plan";
import {
  buildElevenLabsGenerationMetadata,
  parseAudioGenerationMetadata,
  parseElevenLabsAudioGenerationMetadata,
} from "@composer/song/music-generation-provenance";

const REQUEST_ID = "00000000-0000-4000-8000-000000000001";

const VALID_PLAN = createGenerationCompositionPlan([
  {
    text: "[Intro] Warm pad",
    durationMs: 5000,
    positiveStyles: ["ambient"],
    negativeStyles: ["harsh"],
  },
]);

const VALID_V7_METADATA = {
  provider: "elevenlabs",
  modelId: "music_v2",
  prompt: "Warm analog pad swell",
  generatedAt: "2026-07-18T18:30:00.000Z",
  musicLengthMs: 12_000,
  barRange: { startBar: 0, endBar: 4 },
  outputFormat: "mp3_48000_192",
};

describe("buildAudioProvenanceDisplay", () => {
  it("formats compact provenance rows without dumping full plans", () => {
    const display = buildAudioProvenanceDisplay(
      buildElevenLabsGenerationMetadata({
        userPrompt: "Dark pad",
        barRange: { startBar: 0, endBar: 4 },
        musicLengthMs: 8000,
        generatedAt: "2026-07-18T22:00:00.000Z",
        success: {
          clientRequestId: REQUEST_ID,
          generationMode: "compositionPlan",
          submittedCompositionPlan: VALID_PLAN,
          providerRequestId: "req-abc",
        },
      }),
    );

    expect(display.rows.some((row) => row.label === "Plan sections")).toBe(true);
    expect(display.rows.some((row) => row.value.includes("chunks"))).toBe(false);
    expect(display.rightsText).toMatch(/ElevenLabs plan and terms/i);
    expect(
      "submittedCompositionPlan" in display.exportData
        ? display.exportData.submittedCompositionPlan
        : undefined,
    ).toEqual(VALID_PLAN);
  });

  it("shows compact song metadata and timestamp counts in the inspector", () => {
    const display = buildAudioProvenanceDisplay(
      parseElevenLabsAudioGenerationMetadata({
        ...VALID_V7_METADATA,
        generationMode: "prompt",
        clientRequestId: REQUEST_ID,
        providerPrompt: "Dark pad",
        songMetadata: {
          title: "Night Drive",
          genres: ["synthwave"],
          languages: ["en"],
          explicit: false,
        },
        wordTimestamps: [{ word: "drive", startMs: 0, endMs: 500 }],
        waveformVisual: [1, 2, 3],
        providerCompositionPlan: VALID_PLAN,
      }),
    );

    expect(display.rows.some((row) => row.label === "Song title")).toBe(true);
    expect(display.rows.some((row) => row.label === "Genres")).toBe(true);
    expect(display.rows.some((row) => row.label === "Languages")).toBe(true);
    expect(display.rows.some((row) => row.label === "Explicit")).toBe(true);
    expect(display.rows.some((row) => row.label === "Word timestamps")).toBe(true);
    expect(display.rows.some((row) => row.label === "Waveform samples")).toBe(true);
    expect(display.rows.some((row) => row.value.includes("drive"))).toBe(false);
    expect(
      display.rows.find((row) => row.label === "Word timestamps")?.value,
    ).toBe("1");
  });

  it("shows provider song ID conflict warnings in the compact inspector", () => {
    const display = buildAudioProvenanceDisplay(
      parseElevenLabsAudioGenerationMetadata({
        ...VALID_V7_METADATA,
        generationMode: "prompt",
        clientRequestId: REQUEST_ID,
        providerPrompt: "Dark pad",
        providerSongId: "header-song",
        streamProviderSongId: "stream-song",
        providerSongIdConflict: true,
      }),
    );

    expect(
      display.rows.some(
        (row) =>
          row.label === "Song ID note"
          && row.value.includes("Header song ID differs"),
      ),
    ).toBe(true);
    expect(JSON.stringify(display.rows)).toContain("stream-song");
  });

  it("shows provider prompt only when it differs from the user prompt", () => {
    const withDistinctProviderPrompt = buildAudioProvenanceDisplay(
      buildElevenLabsGenerationMetadata({
        userPrompt: "Dark pad",
        barRange: { startBar: 0, endBar: 4 },
        musicLengthMs: 8000,
        success: {
          clientRequestId: REQUEST_ID,
          generationMode: "prompt",
          providerPrompt: "Dark pad. Create an instrumental audio layer...",
        },
      }),
    );
    expect(
      withDistinctProviderPrompt.rows.some(
        (row) => row.label === "Provider prompt",
      ),
    ).toBe(true);

    const withSamePrompt = buildAudioProvenanceDisplay(
      buildElevenLabsGenerationMetadata({
        userPrompt: "Dark pad",
        barRange: { startBar: 0, endBar: 4 },
        musicLengthMs: 8000,
        success: {
          clientRequestId: REQUEST_ID,
          generationMode: "prompt",
          providerPrompt: "Dark pad",
        },
      }),
    );
    expect(
      withSamePrompt.rows.some((row) => row.label === "Provider prompt"),
    ).toBe(false);
  });

  it("accepts Lyria clip metadata without a composition plan", () => {
    const metadata = parseAudioGenerationMetadata({
      provider: "lyria",
      modelId: "lyria-3-clip-preview",
      prompt: "Warm analog pads",
      generatedAt: "2026-12-19T22:00:00.000Z",
      barRange: { startBar: 0, endBar: 4 },
      musicLengthMs: 30_000,
      outputFormat: "audio/mpeg",
      generationMode: "prompt",
      providerPrompt: "Warm analog pads\nCreate a 30-second track.",
      providerSongId: "interaction-1",
      clientRequestId: REQUEST_ID,
    });

    expect(metadata.provider).toBe("lyria");
    const display = buildAudioProvenanceDisplay(metadata);
    expect(display.rightsText).toMatch(/SynthID/i);
    expect(display.rows.some((row) => row.label === "Plan sections")).toBe(
      false,
    );
  });
});
