import { describe, expect, it } from "vitest";
import {
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
} from "@/lib/project";
import {
  reconcileAudioStemSeparationTarget,
  stemSeparationTargetMatchesClip,
  stemSeparationTargetMatchesTrack,
} from "./audio-stem-separation-target";

const track = createEmptyAudioTrack("Hook");
const clip = {
  id: "clip-hook",
  trackId: track.id,
  name: "Hook",
  startBeat: 0,
  durationBeats: 4,
  assetPath: "assets/hook.mp3",
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
};

const project = {
  ...DEMO_PROJECT,
  tracks: [...DEMO_PROJECT.tracks, { ...track, clips: [clip] }],
};

const target = { clipId: clip.id, trackId: track.id };

describe("reconcileAudioStemSeparationTarget", () => {
  it("keeps a valid target when selection still matches", () => {
    expect(
      reconcileAudioStemSeparationTarget(
        {
          ...project,
          selection: {
            ...project.selection,
            clipIds: [clip.id],
            trackIds: [track.id],
          },
        },
        target,
      ),
    ).toEqual(target);
  });

  it("clears the target when the user selects a different clip", () => {
    expect(
      reconcileAudioStemSeparationTarget(
        {
          ...project,
          selection: {
            ...project.selection,
            clipIds: ["clip-other"],
            trackIds: [track.id],
          },
        },
        target,
      ),
    ).toBeNull();
  });

  it("clears the target when the user selects a different track", () => {
    expect(
      reconcileAudioStemSeparationTarget(
        {
          ...project,
          selection: {
            ...project.selection,
            clipIds: [clip.id],
            trackIds: ["trk-other"],
          },
        },
        target,
      ),
    ).toBeNull();
  });
});

describe("stemSeparationTargetMatches", () => {
  it("matches clip and track ids", () => {
    expect(stemSeparationTargetMatchesClip(target, clip.id)).toBe(true);
    expect(stemSeparationTargetMatchesTrack(target, track.id)).toBe(true);
    expect(stemSeparationTargetMatchesClip(target, "clip-other")).toBe(false);
  });
});
