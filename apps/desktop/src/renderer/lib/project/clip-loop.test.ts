import { describe, expect, it } from "vitest";
import type { MidiClip } from "./types";
import {
  expandedMidiClipNotes,
  isMidiClipLooping,
  normalizeMidiClipLoop,
} from "./clip-loop";

const SOURCE_CLIP: MidiClip = {
  id: "clip-loop",
  trackId: "trk",
  name: "Loop",
  startBeat: 8,
  durationBeats: 16,
  loopLengthBeats: 4,
  locked: false,
  notes: [
    { id: "n1", pitch: 60, startBeat: 8, durationBeats: 1, velocity: 90 },
    { id: "n2", pitch: 64, startBeat: 10, durationBeats: 0.5, velocity: 80 },
  ],
};

describe("clip-loop", () => {
  it("normalizes non-looping clips to their full duration", () => {
    const clip = { ...SOURCE_CLIP, durationBeats: 4, loopLengthBeats: undefined };

    expect(isMidiClipLooping(clip)).toBe(false);
    expect(normalizeMidiClipLoop(clip).loopLengthBeats).toBe(4);
    expect(expandedMidiClipNotes(clip)).toEqual(clip.notes);
  });

  it("expands source notes across repeated timeline duration", () => {
    const expanded = expandedMidiClipNotes(SOURCE_CLIP);

    expect(expanded).toHaveLength(8);
    expect(expanded.map((note) => note.startBeat)).toEqual([
      8, 10, 12, 14, 16, 18, 20, 22,
    ]);
    expect(expanded[2].id).toBe("n1-loop-1");
  });

  it("clips repeated notes to the timeline end", () => {
    const clip: MidiClip = {
      ...SOURCE_CLIP,
      durationBeats: 8,
      notes: [{ id: "n-long", pitch: 60, startBeat: 11, durationBeats: 2, velocity: 100 }],
    };

    const expanded = expandedMidiClipNotes(clip);
    expect(expanded.at(-1)).toMatchObject({
      id: "n-long-loop-1",
      startBeat: 15,
      durationBeats: 1,
    });
  });
});
