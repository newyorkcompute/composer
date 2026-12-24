import { describe, expect, it } from "vitest";
import {
  DEFAULT_AUDIO_CLIP_FIELDS,
  createEmptyAudioTrack,
} from "@composer/song";
import {
  isGeneratedInpaintEligibleClip,
  resolveInpaintTargetForClip,
} from "./inpaint-selection";

describe("inpaint-selection", () => {
  it("allows generated clips only", () => {
    const generated = {
      id: "clip-ai",
      trackId: "track-1",
      name: "AI",
      startBeat: 8,
      durationBeats: 16,
      assetPath: "assets/ai.mp3",
      locked: false,
      generationMetadata: {
        provider: "elevenlabs" as const,
        modelId: "music_v2" as const,
        prompt: "Pad",
        generatedAt: "2026-07-18T22:00:00.000Z",
        musicLengthMs: 8000,
        barRange: { startBar: 2, endBar: 6 },
        outputFormat: "mp3_48000_192" as const,
      },
      ...DEFAULT_AUDIO_CLIP_FIELDS,
    };
    const imported = { ...generated, generationMetadata: undefined };

    expect(isGeneratedInpaintEligibleClip(generated)).toBe(true);
    expect(isGeneratedInpaintEligibleClip(imported)).toBe(false);
  });

  it("chooses whole-bar ranges for mid-bar clips", () => {
    const track = createEmptyAudioTrack("AI");
    const clip = {
      id: "clip-ai",
      trackId: track.id,
      name: "AI",
      startBeat: 10,
      durationBeats: 12,
      assetPath: "assets/ai.mp3",
      locked: false,
      ...DEFAULT_AUDIO_CLIP_FIELDS,
      sourceOffsetBeats: 4,
      generationMetadata: {
        provider: "elevenlabs" as const,
        modelId: "music_v2" as const,
        prompt: "Pad",
        generatedAt: "2026-07-18T22:00:00.000Z",
        musicLengthMs: 6000,
        barRange: { startBar: 2, endBar: 5 },
        outputFormat: "mp3_48000_192" as const,
      },
    };

    const resolved = resolveInpaintTargetForClip({
      clip,
      tempoBpm: 120,
      beatsPerBar: 4,
      selectionBarRange: null,
    });

    expect(resolved).toEqual({ barRange: { startBar: 3, endBar: 5 } });
  });

  it("limits looped clips to the bars in their first pass", () => {
    const track = createEmptyAudioTrack("AI");
    const clip = {
      id: "clip-ai",
      trackId: track.id,
      name: "AI",
      startBeat: 0,
      durationBeats: 32,
      loopLengthBeats: 16,
      assetPath: "assets/ai.mp3",
      locked: false,
      ...DEFAULT_AUDIO_CLIP_FIELDS,
    };

    expect(
      resolveInpaintTargetForClip({
        clip,
        tempoBpm: 120,
        beatsPerBar: 4,
        selectionBarRange: null,
      }),
    ).toEqual({ barRange: { startBar: 0, endBar: 4 } });
  });
});
