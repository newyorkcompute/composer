import { describe, expect, it } from "vitest";
import {
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  type AudioClip,
  type AudioTrack,
} from "@composer/song";
import { arrangementRows } from "./arrangement-rows";
import { clipActionBarPlacement } from "./clip-action-bar-placement";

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

function place(above: AudioTrack[], below: AudioTrack[]) {
  const selected = track("selected", 8);
  return clipActionBarPlacement(
    selected.clips[0]!,
    arrangementRows({ tracks: [...above, selected, ...below], groups: [], sharedEffects: [] }),
    24,
  );
}

describe("clipActionBarPlacement", () => {
  it("goes under the clip when nothing is there", () => {
    expect(place([], [])).toEqual({ row: 0, side: "below" });
    expect(place([track("above")], [track("below", 0)])).toEqual({ row: 1, side: "below" });
  });

  it("goes above rather than cover a clip", () => {
    expect(place([track("above")], [track("below", 8)])).toEqual({ row: 1, side: "above" });
  });

  it("skips one track to find room", () => {
    expect(place([], [track("layer", 8)])).toEqual({ row: 1, side: "below" });
    expect(
      place([track("top"), track("above", 8)], [track("below", 8), track("bottom", 8)]),
    ).toEqual({ row: 1, side: "above" });
  });

  it("stays under the clip when there is no room nearby", () => {
    expect(place([], [track("a", 8), track("b", 8)])).toEqual({ row: 0, side: "below" });
  });
});
