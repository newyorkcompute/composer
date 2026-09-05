import { describe, expect, it } from "vitest";
import { createGenerationCompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import {
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
  projectReducer,
  resolveProject,
} from "@/lib/project";
import { buildAudioInpaintPreviewResult } from "./audio-inpaint-preview";

const REQUEST_ID = "00000000-0000-4000-8000-000000000001";

function demoWithAudioClip() {
  const track = createEmptyAudioTrack("AI Hook");
  const clip = {
    id: "clip-ai",
    trackId: track.id,
    name: "AI Hook",
    startBeat: 8,
    durationBeats: 16,
    assetPath: "assets/original.mp3",
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    sourceOffsetBeats: 4,
    gain: 1.2,
    fadeInBeats: 1,
    fadeOutBeats: 2,
    fadeInOffsetBeats: 0.5,
    fadeOutOffsetBeats: 1.5,
    fadeOutAnchorBeats: 14,
    locked: true,
    generationMetadata: {
      provider: "elevenlabs" as const,
      modelId: "music_v2" as const,
      prompt: "Warm pad",
      generatedAt: "2026-07-18T22:00:00.000Z",
      musicLengthMs: 8000,
      barRange: { startBar: 2, endBar: 6 },
      outputFormat: "mp3_48000_192" as const,
      providerSongId: "stored-song",
    },
  };
  return {
    project: {
      ...DEMO_PROJECT,
      tracks: [...DEMO_PROJECT.tracks, { ...track, clips: [clip] }],
    },
    track,
    clip,
  };
}

describe("buildAudioInpaintPreviewResult", () => {
  it("preserves clip controls, resets source offset, and records full window provenance", () => {
    const { project, clip } = demoWithAudioClip();
    const plan = createGenerationCompositionPlan([
      {
        text: "[Edit] Warmer tone",
        durationMs: 4000,
        positiveStyles: ["warm"],
        negativeStyles: [],
      },
    ]);

    const result = buildAudioInpaintPreviewResult({
      project,
      target: {
        clipId: clip.id,
        trackId: clip.trackId,
        barRange: { startBar: 2, endBar: 4 },
      },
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

    expect(result.clip).toMatchObject({
      id: clip.id,
      trackId: clip.trackId,
      startBeat: clip.startBeat,
      durationBeats: clip.durationBeats,
      gain: 1.2,
      fadeInBeats: 1,
      fadeOutBeats: 2,
      fadeInOffsetBeats: 0.5,
      fadeOutOffsetBeats: 1.5,
      fadeOutAnchorBeats: 14,
      locked: true,
      assetPath: "assets/inpaint.mp3",
      sourceOffsetBeats: 0,
    });
    expect(result.clip.generationMetadata).toMatchObject({
      musicLengthMs: 8000,
      generationMode: "inpaint",
      providerSongId: "new-song",
      sourceProviderSongId: "stored-song",
      submittedCompositionPlan: plan,
    });
  });

  it("supports preview apply, reject, and one undo atomically", () => {
    const { project, clip } = demoWithAudioClip();
    const plan = createGenerationCompositionPlan([
      {
        text: "[Edit]",
        durationMs: 4000,
        positiveStyles: ["warm"],
        negativeStyles: [],
      },
    ]);
    const preview = buildAudioInpaintPreviewResult({
      project,
      target: {
        clipId: clip.id,
        trackId: clip.trackId,
        barRange: { startBar: 2, endBar: 4 },
      },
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

    let state = projectReducer(
      { committed: project, contentRevision: 0, past: [], future: [], preview: null },
      {
        type: "START_PREVIEW",
        transaction: {
          takes: [{ id: "take-inpaint", name: clip.name, patches: preview.patches }],
          activeTakeId: "take-inpaint",
        },
      },
    );

    const previewTrack = resolveProject(state).tracks.find(
      (track) => track.id === clip.trackId && track.kind === "audio",
    );
    const previewClip =
      previewTrack?.kind === "audio"
        ? previewTrack.clips.find((candidate) => candidate.id === clip.id)
        : undefined;
    expect(previewClip?.assetPath).toBe("assets/inpaint.mp3");

    state = projectReducer(state, { type: "REJECT_PREVIEW" });
    const rejectedTrack = state.committed.tracks.find(
      (track) => track.id === clip.trackId && track.kind === "audio",
    );
    const rejectedClip = rejectedTrack?.kind === "audio"
      ? rejectedTrack.clips.find((candidate) => candidate.id === clip.id)
      : undefined;
    expect(rejectedClip?.assetPath).toBe("assets/original.mp3");
    expect(rejectedClip?.sourceOffsetBeats).toBe(4);

    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [{ id: "take-inpaint", name: clip.name, patches: preview.patches }],
        activeTakeId: "take-inpaint",
      },
    });
    state = projectReducer(state, { type: "APPLY_PREVIEW" });
    const appliedTrack = state.committed.tracks.find(
      (track) => track.id === clip.trackId && track.kind === "audio",
    );
    const appliedClip = appliedTrack?.kind === "audio"
      ? appliedTrack.clips.find((candidate) => candidate.id === clip.id)
      : undefined;
    expect(appliedClip?.assetPath).toBe("assets/inpaint.mp3");
    expect(appliedClip?.sourceOffsetBeats).toBe(0);

    state = projectReducer(state, { type: "UNDO" });
    const undoneTrack = state.committed.tracks.find(
      (track) => track.id === clip.trackId && track.kind === "audio",
    );
    const undoneClip = undoneTrack?.kind === "audio"
      ? undoneTrack.clips.find((candidate) => candidate.id === clip.id)
      : undefined;
    expect(undoneClip?.assetPath).toBe("assets/original.mp3");
  });
});
