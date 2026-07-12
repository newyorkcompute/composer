import { describe, expect, it } from "vitest";
import type { AudioClip, MidiClip } from "@/lib/project";
import {
  midiClipMiniNoteRects,
  moveAudioClip,
  moveMidiClip,
  resizeMidiClipLoop,
  snapClipBeat,
} from "./clip-edit";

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

const audioClip: AudioClip = {
  id: "clip-audio",
  trackId: "trk-audio",
  name: "Audio",
  startBeat: 12,
  durationBeats: 8,
  assetPath: "assets/audio/hook.wav",
  locked: false,
};

describe("clip-edit", () => {
  it("snaps clip edits to sixteenth-note beats", () => {
    expect(snapClipBeat(1.12)).toBe(1);
    expect(snapClipBeat(1.13)).toBe(1.25);
  });

  it("moves MIDI clips and shifts source notes by the same delta", () => {
    const moved = moveMidiClip(midiClip, 2.12, 48);

    expect(moved.startBeat).toBe(10);
    expect(moved.notes.map((note) => note.startBeat)).toEqual([10, 12]);
  });

  it("snaps an off-grid clip onto the visible bar grid", () => {
    const offGrid = {
      ...midiClip,
      startBeat: 8.5,
      notes: midiClip.notes.map((note) => ({ ...note, startBeat: note.startBeat + 0.5 })),
    };
    const moved = moveMidiClip(offGrid, 2.1, 48, 4);

    expect(moved.startBeat).toBe(12);
    expect(moved.notes.map((note) => note.startBeat)).toEqual([12, 14]);
  });

  it("clamps clip movement to the project bounds", () => {
    expect(moveMidiClip(midiClip, -99, 48).startBeat).toBe(0);
    expect(moveAudioClip(audioClip, 99, 24).startBeat).toBe(16);
  });

  it("resizes MIDI loop duration without shrinking below source length", () => {
    const looped = resizeMidiClipLoop(midiClip, 12.1, 48);
    expect(looped).toMatchObject({
      durationBeats: 12,
      loopOffsetBeats: 0,
      loopLengthBeats: 4,
    });

    expect(resizeMidiClipLoop(looped, 2, 48).durationBeats).toBe(4);
    expect(resizeMidiClipLoop(midiClip, 10.1, 48, 4).durationBeats).toBe(12);
  });

  it("creates compressed mini-note rectangles for repeated MIDI content", () => {
    const looped = resizeMidiClipLoop(midiClip, 8, 48);
    const rects = midiClipMiniNoteRects(looped);

    expect(rects).toHaveLength(4);
    expect(rects.some((rect) => rect.isRepeat)).toBe(true);
    expect(rects.every((rect) => rect.leftPercent >= 0 && rect.leftPercent <= 100))
      .toBe(true);
    expect(rects.every((rect) => rect.heightPercent === 6)).toBe(true);
    expect(new Set(rects.map((rect) => rect.topPercent)).size).toBe(2);
  });
});
