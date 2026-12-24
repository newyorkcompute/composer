import { describe, expect, it } from "vitest";
import {
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
} from "@composer/song";
import {
  reconcileAudioStemSeparationTarget,
  resolveStemSeparationClipId,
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

  it("keeps the target when selection drifts to another clip or track", () => {
    expect(
      reconcileAudioStemSeparationTarget(
        {
          ...project,
          selection: {
            ...project.selection,
            clipIds: ["clip-other"],
            trackIds: ["trk-other"],
          },
        },
        target,
      ),
    ).toEqual(target);
  });

  it("clears the target when the clip is deleted or moved off its track", () => {
    expect(
      reconcileAudioStemSeparationTarget(
        {
          ...project,
          tracks: [...DEMO_PROJECT.tracks, { ...track, clips: [] }],
        },
        target,
      ),
    ).toBeNull();
  });
});

describe("resolveStemSeparationClipId", () => {
  it("prefers explicit clipId over attached target and selection", () => {
    expect(
      resolveStemSeparationClipId({
        explicitClipId: "clip-explicit",
        attachedTarget: target,
        selectedClipIds: ["clip-selected"],
      }),
    ).toBe("clip-explicit");
  });

  it("uses attached target when explicit clipId is omitted", () => {
    expect(
      resolveStemSeparationClipId({
        attachedTarget: target,
        selectedClipIds: ["clip-selected"],
      }),
    ).toBe("clip-hook");
  });

  it("falls back to a single selected clip when no target is attached", () => {
    expect(
      resolveStemSeparationClipId({
        attachedTarget: null,
        selectedClipIds: ["clip-selected"],
      }),
    ).toBe("clip-selected");
  });

  it("returns undefined when nothing resolves a clip", () => {
    expect(
      resolveStemSeparationClipId({
        attachedTarget: null,
        selectedClipIds: [],
      }),
    ).toBeUndefined();
  });
});

describe("stemSeparationTargetMatches", () => {
  it("matches clip and track ids", () => {
    expect(stemSeparationTargetMatchesClip(target, clip.id)).toBe(true);
    expect(stemSeparationTargetMatchesTrack(target, track.id)).toBe(true);
    expect(stemSeparationTargetMatchesClip(target, "clip-other")).toBe(false);
  });
});
