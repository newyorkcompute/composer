import { describe, expect, it, vi } from "vitest";
import { MidiInputRecorder } from "./midi-input-recorder";

describe("MidiInputRecorder", () => {
  it("records note on then off with the correct beat span", () => {
    const getCurrentBeat = vi
      .fn()
      .mockReturnValueOnce(4)
      .mockReturnValueOnce(6);
    const recorder = new MidiInputRecorder(getCurrentBeat);

    recorder.handleMessage(new Uint8Array([0x90, 60, 100]), 4);
    recorder.handleMessage(new Uint8Array([0x80, 60, 0]), 6);

    const notes = recorder.finish(6);
    expect(notes).toEqual([
      expect.objectContaining({
        pitch: 60,
        startBeat: 4,
        durationBeats: 2,
        velocity: 100,
      }),
    ]);
  });

  it("ignores notes played and released before the count-in ends", () => {
    const recorder = new MidiInputRecorder(() => 4);

    recorder.handleMessage(new Uint8Array([0x90, 60, 100]));
    recorder.handleMessage(new Uint8Array([0x80, 60, 0]));

    expect(recorder.finish(4)).toEqual([]);
  });

  it("ignores notes played while the song is not heard", () => {
    const getCurrentBeat = vi.fn<() => number | null>(() => null);
    const recorder = new MidiInputRecorder(getCurrentBeat);

    recorder.handleMessage(new Uint8Array([0x90, 60, 100]));
    getCurrentBeat.mockReturnValue(4);
    recorder.handleMessage(new Uint8Array([0x80, 60, 0]));

    expect(recorder.finish(5)).toEqual([]);
  });

  it("closes unmatched note-on events at stop", () => {
    const recorder = new MidiInputRecorder(() => 8);

    recorder.handleMessage(new Uint8Array([0x90, 64, 90]), 5);
    const notes = recorder.finish(9);

    expect(notes).toEqual([
      expect.objectContaining({
        pitch: 64,
        startBeat: 5,
        durationBeats: 4,
        velocity: 90,
      }),
    ]);
  });
});
