import { describe, expect, it } from "vitest";
import { createGenerationCompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import {
  createEmptyAudioTrack,
  DEMO_PROJECT,
  type Project,
} from "@/lib/project";
import {
  buildAudioGenerationResult,
  resolveAudioGenerationBarRange,
} from "./audio-generation-preview";
import { beatsToDurationSeconds } from "@composer/desktop/shared/audio-clip-alignment";

const REQUEST_ID = "00000000-0000-4000-8000-000000000001";

function generationSuccess(overrides: Record<string, unknown> = {}) {
  return {
    clientRequestId: REQUEST_ID,
    generationMode: "prompt" as const,
    providerPrompt: "Dark atmospheric pad. Create an instrumental audio layer...",
    providerRequestId: "req-123",
    ...overrides,
  };
}

function projectWithAudioTrack(): {
  project: Project;
  trackId: string;
} {
  const track = createEmptyAudioTrack("Atmosphere");
  return {
    trackId: track.id,
    project: {
      ...DEMO_PROJECT,
      tempo: 120,
      tracks: [...DEMO_PROJECT.tracks, track],
    },
  };
}

describe("buildAudioGenerationResult", () => {
  it("targets the requested audio track and stores safe provenance metadata", () => {
    const { project, trackId } = projectWithAudioTrack();
    const result = buildAudioGenerationResult({
      project,
      target: {
        trackId,
        barRange: { startBar: 4, endBar: 8 },
      },
      imported: {
        name: "eleven-music.mp3",
        assetPath: "assets/eleven-music.mp3",
        url: "composer-asset://project/assets/eleven-music.mp3",
        generationSuccess: generationSuccess(),
      },
      durationBeats: 16,
      prompt: "  Dark atmospheric pad  ",
      providerPrompt: "Dark atmospheric pad. Create an instrumental audio layer...",
      timing: {
        musicLengthMs: 8_000,
        requestedLengthMs: 8_000,
        startBeat: 16,
        barCount: 4,
        wasClamped: false,
      },
      generatedAt: "2026-07-18T22:00:00.000Z",
    });

    expect(result.clip).toMatchObject({
      trackId,
      name: "Dark atmospheric pad",
      startBeat: 16,
      durationBeats: 16,
      assetPath: "assets/eleven-music.mp3",
      generationMetadata: {
        provider: "elevenlabs",
        modelId: "music_v2_5",
        prompt: "Dark atmospheric pad",
        providerPrompt: "Dark atmospheric pad. Create an instrumental audio layer...",
        generationMode: "prompt",
        clientRequestId: REQUEST_ID,
        providerRequestId: "req-123",
        generatedAt: "2026-07-18T22:00:00.000Z",
        musicLengthMs: 8_000,
        barRange: { startBar: 4, endBar: 8 },
        outputFormat: "mp3_48000_192",
      },
    });
    expect(result.patches).toEqual([
      {
        type: "addAudioClip",
        trackId,
        clip: result.clip,
      },
    ]);
    expect(result.clip.generationMetadata).not.toHaveProperty("enrichedPrompt");
    expect(result.clip.generationMetadata).not.toHaveProperty("apiKey");
  });

  it("stores the exact submitted composition plan for plan generations", () => {
    const plan = createGenerationCompositionPlan([
      {
        text: "[Intro] Warm pad",
        durationMs: 5000,
        positiveStyles: ["ambient"],
        negativeStyles: ["harsh"],
      },
    ]);
    const { project, trackId } = projectWithAudioTrack();
    const result = buildAudioGenerationResult({
      project,
      target: {
        trackId,
        barRange: { startBar: 0, endBar: 4 },
      },
      imported: {
        name: "eleven-music.mp3",
        assetPath: "assets/eleven-music.mp3",
        url: "composer-asset://project/assets/eleven-music.mp3",
        generationSuccess: generationSuccess({
          generationMode: "compositionPlan",
          submittedCompositionPlan: plan,
          providerPrompt: undefined,
        }),
      },
      durationBeats: 16,
      prompt: "Composition plan: Intro",
      compositionPlan: plan,
      timing: {
        musicLengthMs: 5_000,
        requestedLengthMs: 5_000,
        startBeat: 0,
        barCount: 4,
        wasClamped: false,
      },
    });

    expect(
      result.clip.generationMetadata &&
        "submittedCompositionPlan" in result.clip.generationMetadata
        ? result.clip.generationMetadata.submittedCompositionPlan
        : undefined,
    ).toEqual(plan);
    expect(result.clip.generationMetadata?.generationMode).toBe("compositionPlan");
  });

  it("keeps natural length for large provider overrun by default", () => {
    const { project, trackId } = projectWithAudioTrack();
    const result = buildAudioGenerationResult({
      project,
      target: {
        trackId,
        barRange: { startBar: 4, endBar: 6 },
      },
      imported: {
        name: "eleven-music.mp3",
        assetPath: "assets/eleven-music.mp3",
        url: "composer-asset://project/assets/eleven-music.mp3",
        generationSuccess: generationSuccess(),
      },
      durationBeats: 9,
      prompt: "Short texture",
      timing: {
        musicLengthMs: 4_000,
        requestedLengthMs: 4_000,
        startBeat: 16,
        barCount: 2,
        wasClamped: false,
      },
    });

    expect(result.clip).toMatchObject({
      startBeat: 16,
      durationBeats: 9,
      alignment: {
        mode: "keep",
        driftBeats: 1,
      },
    });
  });

  it("trims small provider overrun to the selected bar range", () => {
    const { project, trackId } = projectWithAudioTrack();
    const result = buildAudioGenerationResult({
      project,
      target: {
        trackId,
        barRange: { startBar: 4, endBar: 6 },
      },
      imported: {
        name: "eleven-music.mp3",
        assetPath: "assets/eleven-music.mp3",
        url: "composer-asset://project/assets/eleven-music.mp3",
        generationSuccess: generationSuccess(),
      },
      durationBeats: 8.05,
      prompt: "Short texture",
      timing: {
        musicLengthMs: 4_000,
        requestedLengthMs: 4_000,
        startBeat: 16,
        barCount: 2,
        wasClamped: false,
      },
    });

    expect(result.clip).toMatchObject({
      startBeat: 16,
      durationBeats: 8,
      alignment: {
        mode: "trim",
      },
    });
  });

  it("defaults exact decoded-vs-grid matches to keep even when provider ms differs", () => {
    const { project, trackId } = projectWithAudioTrack();
    const result = buildAudioGenerationResult({
      project,
      target: {
        trackId,
        barRange: { startBar: 0, endBar: 4 },
      },
      imported: {
        name: "eleven-music.mp3",
        assetPath: "assets/eleven-music.mp3",
        url: "composer-asset://project/assets/eleven-music.mp3",
        generationSuccess: generationSuccess(),
      },
      durationBeats: 16,
      prompt: "Warm pad",
      timing: {
        musicLengthMs: 30_000,
        requestedLengthMs: 30_000,
        startBeat: 0,
        barCount: 4,
        wasClamped: true,
      },
    });

    expect(result.clip).toMatchObject({
      durationBeats: 16,
      alignment: {
        mode: "keep",
        driftMs: 0,
        driftBeats: 0,
        requestedDurationSeconds: beatsToDurationSeconds(16, 120),
      },
    });
    expect(result.clip.generationMetadata?.musicLengthMs).toBe(30_000);
  });

  it("uses bar-grid duration for drift when provider ms covers a longer range", () => {
    const { project, trackId } = projectWithAudioTrack();
    const result = buildAudioGenerationResult({
      project,
      target: {
        trackId,
        barRange: { startBar: 0, endBar: 8 },
      },
      imported: {
        name: "eleven-music.mp3",
        assetPath: "assets/eleven-music.mp3",
        url: "composer-asset://project/assets/eleven-music.mp3",
        generationSuccess: generationSuccess(),
      },
      durationBeats: 16,
      prompt: "Warm pad",
      timing: {
        musicLengthMs: 30_000,
        requestedLengthMs: 30_000,
        startBeat: 0,
        barCount: 8,
        wasClamped: true,
      },
    });

    expect(result.clip.alignment).toMatchObject({
      mode: "keep",
      driftBeats: -16,
      requestedDurationBeats: 32,
    });
  });

  it("auto-selects stretch for large mismatches when beat evidence is high confidence", () => {
    const { project, trackId } = projectWithAudioTrack();
    const result = buildAudioGenerationResult({
      project,
      target: {
        trackId,
        barRange: { startBar: 4, endBar: 6 },
      },
      imported: {
        name: "eleven-music.mp3",
        assetPath: "assets/eleven-music.mp3",
        url: "composer-asset://project/assets/eleven-music.mp3",
        generationSuccess: generationSuccess(),
      },
      durationBeats: 9,
      prompt: "Short texture",
      timing: {
        musicLengthMs: 4_000,
        requestedLengthMs: 4_000,
        startBeat: 16,
        barCount: 2,
        wasClamped: false,
      },
      beatDetectionEvidence: {
        status: "high",
        confidence: 0.85,
        estimatedBpm: 120,
        transientCount: 8,
        matchesProjectTempo: true,
        method: "local-transient-bpm",
      },
    });

    expect(result.clip.alignment).toMatchObject({
      mode: "stretch",
      beatDetectionStatus: "high",
      beatDetectionEstimatedBpm: 120,
    });
  });

  it("stores unavailable beat detection by default on the direct UI path", () => {
    const { project, trackId } = projectWithAudioTrack();
    const result = buildAudioGenerationResult({
      project,
      target: {
        trackId,
        barRange: { startBar: 0, endBar: 4 },
      },
      imported: {
        name: "eleven-music.mp3",
        assetPath: "assets/eleven-music.mp3",
        url: "composer-asset://project/assets/eleven-music.mp3",
        generationSuccess: generationSuccess(),
      },
      durationBeats: 16,
      prompt: "Warm pad",
      timing: {
        musicLengthMs: 8_000,
        requestedLengthMs: 8_000,
        startBeat: 0,
        barCount: 4,
        wasClamped: false,
      },
    });

    expect(result.clip.alignment?.beatDetectionStatus).toBe("unavailable");
  });

  it("rejects a target that is not an audio track", () => {
    expect(() =>
      buildAudioGenerationResult({
        project: DEMO_PROJECT,
        target: {
          trackId: DEMO_PROJECT.tracks[0].id,
          barRange: { startBar: 0, endBar: 4 },
        },
        imported: {
          name: "music.mp3",
          assetPath: "assets/music.mp3",
          url: "composer-asset://project/assets/music.mp3",
        },
        durationBeats: 16,
        prompt: "Ambient pad",
        timing: {
          musicLengthMs: 8_000,
          requestedLengthMs: 8_000,
          startBeat: 0,
          barCount: 4,
          wasClamped: false,
        },
      }),
    ).toThrow(/target audio track/i);
  });
});

describe("resolveAudioGenerationBarRange", () => {
  it("keeps an existing selection when the click lands inside it", () => {
    expect(
      resolveAudioGenerationBarRange({
        clickedBeat: 20,
        beatsPerBar: 4,
        projectLengthBars: 32,
        selectedRange: { startBar: 4, endBar: 8 },
      }),
    ).toEqual({ startBar: 4, endBar: 8 });
  });

  it("creates a four-bar range and clamps it at the project end", () => {
    expect(
      resolveAudioGenerationBarRange({
        clickedBeat: 29,
        beatsPerBar: 4,
        projectLengthBars: 8,
        selectedRange: null,
      }),
    ).toEqual({ startBar: 7, endBar: 8 });
  });
});
