import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "@composer/song/demo";
import { DEFAULT_AUDIO_CLIP_FIELDS, createEmptyAudioTrack } from "@composer/song";
import {
  captureInpaintSourceSnapshot,
  findAudioClipById,
  inpaintSourceSnapshotMatches,
} from "./inpaint-source-stale";

describe("inpaint-source-stale", () => {
  it("detects source-affecting changes and ignores control-only edits", () => {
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
      locked: false,
    };
    const project = {
      ...DEMO_PROJECT,
      tracks: [...DEMO_PROJECT.tracks, { ...track, clips: [clip] }],
    };
    const snapshot = captureInpaintSourceSnapshot(clip, project);

    const gainEditedClip = { ...clip, gain: 1.5, fadeInBeats: 2, locked: true };
    expect(
      inpaintSourceSnapshotMatches(snapshot, gainEditedClip, project),
    ).toBe(true);

    const movedClip = { ...clip, startBeat: 12 };
    expect(inpaintSourceSnapshotMatches(snapshot, movedClip, project)).toBe(false);

    const tempoChangedProject = { ...project, tempo: project.tempo + 4 };
    expect(
      inpaintSourceSnapshotMatches(snapshot, clip, tempoChangedProject),
    ).toBe(false);

    expect(findAudioClipById(project, clip.id)).toEqual(clip);
  });
});
