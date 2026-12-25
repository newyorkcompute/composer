import { describe, expect, it } from "vitest";
import type { MidiClip } from "@composer/song";
import type { ClipGroupItem } from "@composer/song/clip-edit";
import { buildSplitClipsPatches } from "./clip-group";

const midiClip: MidiClip = {
  id: "clip-1",
  trackId: "trk-1",
  name: "Clip",
  startBeat: 8,
  durationBeats: 4,
  locked: false,
  notes: [],
};

function midiItem(
  clip: MidiClip,
  overrides: Partial<ClipGroupItem> = {},
): ClipGroupItem {
  return {
    kind: "midi",
    trackId: clip.trackId,
    trackIndex: 0,
    clip,
    ...overrides,
  };
}

describe("buildSplitClipsPatches", () => {
  it("splits only unlocked clips whose interior contains the split beat", () => {
    const items = [
      midiItem(midiClip),
      midiItem({ ...midiClip, id: "clip-2", locked: true }),
      midiItem({
        ...midiClip,
        id: "clip-3",
        startBeat: 0,
        durationBeats: 4,
      }),
    ];

    const splitClipIds = (splitBeat: number) =>
      buildSplitClipsPatches(items, splitBeat).patches.flatMap((patch) =>
        patch.type === "replaceMidiClip" ? [patch.clip.id] : [],
      );
    expect(splitClipIds(10)).toEqual(["clip-1"]);
    expect(splitClipIds(8)).toEqual([]);
    expect(splitClipIds(12)).toEqual([]);
  });
});
