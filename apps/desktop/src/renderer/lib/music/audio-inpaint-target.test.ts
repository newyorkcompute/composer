import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "@composer/song/demo";
import { DEFAULT_AUDIO_CLIP_FIELDS, createEmptyAudioTrack } from "@composer/song";
import {
  findAudioClipOnProject,
  reconcileAudioInpaintTarget,
} from "./audio-inpaint-target";

function demoWithGeneratedClip() {
  const track = createEmptyAudioTrack("AI Hook");
  const clip = {
    id: "clip-ai",
    trackId: track.id,
    name: "AI Hook",
    startBeat: 8,
    durationBeats: 16,
    assetPath: "assets/ai.mp3",
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    sourceOffsetBeats: 4,
    generationMetadata: {
      provider: "elevenlabs" as const,
      modelId: "music_v2" as const,
      prompt: "Pad",
      generatedAt: "2026-07-18T22:00:00.000Z",
      musicLengthMs: 8000,
      barRange: { startBar: 2, endBar: 6 },
      outputFormat: "mp3_48000_192" as const,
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

describe("audio-inpaint-target", () => {
  it("finds audio clips on the project", () => {
    const { project, clip, track } = demoWithGeneratedClip();
    expect(findAudioClipOnProject(project, clip.id)).toEqual({
      trackId: track.id,
      clip,
    });
  });

  it("syncs barRange when the same clip gets a new valid timeline selection", () => {
    const { project, clip, track } = demoWithGeneratedClip();
    const synced = reconcileAudioInpaintTarget(
      {
        ...project,
        selection: {
          ...project.selection,
          clipIds: [clip.id],
          barRange: { startBar: 3, endBar: 5 },
        },
      },
      {
        clipId: clip.id,
        trackId: track.id,
        barRange: { startBar: 2, endBar: 4 },
      },
    );

    expect(synced).toEqual({
      clipId: clip.id,
      trackId: track.id,
      barRange: { startBar: 3, endBar: 5 },
    });
  });

  it("keeps the attachment when selection changes on another clip", () => {
    const { project, clip, track } = demoWithGeneratedClip();
    const target = {
      clipId: clip.id,
      trackId: track.id,
      barRange: { startBar: 2, endBar: 4 },
    };

    expect(
      reconcileAudioInpaintTarget(
        {
          ...project,
          selection: {
            ...project.selection,
            clipIds: ["other-clip"],
            barRange: { startBar: 0, endBar: 8 },
          },
        },
        target,
      ),
    ).toEqual(target);
  });

  it("clears the attachment when the clip is deleted", () => {
    const { project, track } = demoWithGeneratedClip();
    expect(
      reconcileAudioInpaintTarget(
        {
          ...project,
          tracks: project.tracks.map((candidate) =>
            candidate.id === track.id && candidate.kind === "audio"
              ? { ...candidate, clips: [] }
              : candidate,
          ),
        },
        {
          clipId: "clip-ai",
          trackId: track.id,
          barRange: { startBar: 2, endBar: 4 },
        },
      ),
    ).toBeNull();
  });

  it("clears the attachment when the track is no longer audio", () => {
    const { project, track } = demoWithGeneratedClip();
    expect(
      reconcileAudioInpaintTarget(
        {
          ...project,
          tracks: project.tracks.filter((candidate) => candidate.id !== track.id),
        },
        {
          clipId: "clip-ai",
          trackId: track.id,
          barRange: { startBar: 2, endBar: 4 },
        },
      ),
    ).toBeNull();
  });
});
