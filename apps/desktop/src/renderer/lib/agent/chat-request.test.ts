import { describe, expect, it } from "vitest";
import {
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
  type AudioClip,
} from "@composer/song";
import { addLayerRequest, layerBarRange } from "./chat-request";

const clip = (startBeat: number, durationBeats: number): AudioClip => ({
  id: `at-${startBeat}`,
  trackId: "track",
  name: "Loop",
  startBeat,
  durationBeats,
  assetPath: "assets/loop.wav",
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
});

function rangeFor(clips: AudioClip[], selected: number, lengthBars = 32) {
  return layerBarRange(
    clips[selected]!,
    { ...createEmptyAudioTrack("Audio"), id: "track", clips },
    { ...DEMO_PROJECT, lengthBars },
  );
}

describe("layerBarRange", () => {
  it("covers every bar the clip touches", () => {
    expect(rangeFor([clip(6, 8)], 0)).toEqual({ startBar: 1, endBar: 4 });
  });

  it("covers the whole loop when it is chopped or repeated", () => {
    const pieces = [clip(8, 1), clip(4, 4), clip(9, 7), clip(16, 8)];
    for (const selected of pieces.keys()) {
      expect(rangeFor(pieces, selected)).toEqual({ startBar: 1, endBar: 6 });
    }
  });

  it("stops at a gap of a bar or more, and at the end of the project", () => {
    expect(rangeFor([clip(0, 4), clip(12, 8)], 0)).toEqual({ startBar: 0, endBar: 1 });
    expect(rangeFor([clip(0, 4), clip(12, 8)], 1, 4)).toEqual({ startBar: 3, endBar: 4 });
  });
});

describe("addLayerRequest", () => {
  it("names the part and the bars, or leaves the part to the user", () => {
    expect(addLayerRequest({ startBar: 0, endBar: 4 }, "Bass")).toEqual({
      text: "Add a bass layer to bars 1–4",
    });
    expect(addLayerRequest({ startBar: 0, endBar: 8 }, "Vocals")).toEqual({
      text: "Add vocals to bars 1–8",
    });
    expect(addLayerRequest({ startBar: 2, endBar: 3 })).toEqual({
      text: "To bar 3, add a layer of ",
      isDraft: true,
    });
  });
});
