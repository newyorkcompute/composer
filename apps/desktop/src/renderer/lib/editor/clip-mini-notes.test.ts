import { describe, expect, it } from "vitest";
import { type MidiClip } from "@composer/song";
import { resizeMidiClipLoop } from "@composer/song/clip-edit";
import { getMidiClipMiniNoteRects, midiClipMiniNoteRects, midiClipNotePaths } from "./clip-mini-notes";

const midiClip: MidiClip = {
  id: "clip-midi",
  trackId: "trk-midi",
  name: "MIDI",
  startBeat: 8,
  durationBeats: 4,
  locked: false,
  notes: [
    { id: "n1", pitch: 60, startBeat: 8, durationBeats: 1, velocity: 90 },
    { id: "n2", pitch: 64, startBeat: 10, durationBeats: 0.5, velocity: 80 },
  ],
};

describe("clip mini notes", () => {
  it("reuses cached mini-note rectangles for the same immutable clip", () => {
    const first = getMidiClipMiniNoteRects(midiClip);
    const second = getMidiClipMiniNoteRects(midiClip);
    expect(second).toBe(first);

    const changed = getMidiClipMiniNoteRects({
      ...midiClip,
      durationBeats: midiClip.durationBeats + 1,
    });
    expect(changed).not.toBe(first);
    expect(changed.length).toBeGreaterThan(0);
  });

  it("creates compressed mini-note rectangles for repeated MIDI content", () => {
    const looped = resizeMidiClipLoop(midiClip, 8, 48);
    const rects = midiClipMiniNoteRects(looped);

    expect(rects).toHaveLength(4);
    expect(rects.some((rect) => rect.isRepeat)).toBe(true);
    expect(rects.every((rect) => rect.leftPercent >= 0 && rect.leftPercent <= 100))
      .toBe(true);
    expect(rects.every((rect) => rect.heightPercent >= 5)).toBe(true);
    expect(new Set(rects.map((rect) => rect.topPercent)).size).toBe(2);
  });

  it("renders taller mini-notes when a clip has a single pitch", () => {
    const mono: MidiClip = {
      ...midiClip,
      notes: [{ id: "n1", pitch: 60, startBeat: 8, durationBeats: 1, velocity: 100 }],
    };
    const rects = midiClipMiniNoteRects(mono);
    expect(rects).toHaveLength(1);
    expect(rects[0].heightPercent).toBeGreaterThanOrEqual(12);
    expect(rects[0].heightPercent).toBeLessThanOrEqual(16);
  });

  it("draws notes in pixels, with repeats apart and nothing too small to see", () => {
    // Two notes in four beats, then the same again.
    const { notes, repeats } = midiClipNotePaths(resizeMidiClipLoop(midiClip, 8, 48), 800, 100);
    const boxes = (path: string) =>
      [...path.matchAll(/M(\d+) (\d+)h(\d+)/g)].map(([, x, y, width]) => [
        Number(x) - 1,
        Number(y),
        Number(width) + 2,
      ]);
    expect(boxes(notes)).toEqual([
      [0, 84, 100],
      [200, 8, 50],
    ]);
    expect(boxes(repeats)).toEqual([
      [400, 84, 100],
      [600, 8, 50],
    ]);

    const tiny = midiClipNotePaths(midiClip, 8, 10).notes;
    expect(boxes(tiny).map(([, , width]) => width)).toEqual([3, 3]);
  });
});
