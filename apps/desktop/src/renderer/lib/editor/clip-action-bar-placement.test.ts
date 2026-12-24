import { describe, expect, it } from "vitest";
import {
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  type AudioClip,
  type AudioTrack,
} from "@composer/song";
import { arrangementRows } from "./arrangement-rows";
import { clipActionBarSide } from "./clip-action-bar-placement";

function track(id: string, startBeat?: number): AudioTrack {
  const clip: AudioClip = {
    id: `${id}-clip`,
    trackId: id,
    name: id,
    startBeat: startBeat ?? 0,
    durationBeats: 4,
    assetPath: "assets/loop.wav",
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
  };
  return {
    ...createEmptyAudioTrack(id),
    id,
    clips: startBeat === undefined ? [] : [clip],
  };
}

function side(above: AudioTrack[], below: AudioTrack[]) {
  const selected = track("selected", 8);
  return clipActionBarSide(
    selected.clips[0]!,
    arrangementRows({ tracks: [...above, selected, ...below], groups: [], sharedEffects: [] }),
    24,
  );
}

describe("clipActionBarSide", () => {
  it("goes under the clip when nothing is there", () => {
    expect(side([], [])).toBe("below");
    expect(side([track("above")], [track("below", 0)])).toBe("below");
  });

  it("goes above rather than cover a clip", () => {
    expect(side([track("above")], [track("below", 8)])).toBe("above");
  });

  it("stays under the clip when both sides are taken or it is the first track", () => {
    expect(side([track("above", 8)], [track("below", 8)])).toBe("below");
    expect(side([], [track("below", 8)])).toBe("below");
  });
});
