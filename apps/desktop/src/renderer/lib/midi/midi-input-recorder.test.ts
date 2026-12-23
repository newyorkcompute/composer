import { describe, expect, it, vi } from "vitest";
import { MidiInputRecorder } from "./midi-input-recorder";
import type { MidiKeyEvent } from "./midi-keyboards";

/** A recorder where the song is heard at one beat per millisecond, unless told otherwise. */
function startRecorder(getBeatAt: (atMs: number) => number | null = (atMs) => atMs) {
  let listener: ((event: MidiKeyEvent) => void) | undefined;
  const unsubscribe = vi.fn();
  const recorder = new MidiInputRecorder(getBeatAt);
  recorder.start({
    subscribe: (next) => {
      listener = next;
      return unsubscribe;
    },
  });
  const key = (type: MidiKeyEvent["type"], pitch: number, atMs: number, velocity = 100) =>
    listener?.({ type, pitch, velocity, atMs });
  return { recorder, key, unsubscribe };
}

describe("MidiInputRecorder", () => {
  it("places a note where the song was when the key moved", () => {
    const { recorder, key } = startRecorder();
    key("down", 60, 4);
    key("up", 60, 6);

    expect(recorder.finish(9)).toEqual([
      expect.objectContaining({ pitch: 60, startBeat: 4, durationBeats: 2, velocity: 100 }),
    ]);
  });

  it("ignores notes played and released before the count-in ends", () => {
    const { recorder, key } = startRecorder(() => 4);
    key("down", 60, 0);
    key("up", 60, 1);

    expect(recorder.finish(4)).toEqual([]);
  });

  it("ignores notes played while the song is not heard", () => {
    const { recorder, key } = startRecorder((atMs) => (atMs < 4 ? null : atMs));
    key("down", 60, 3);
    key("up", 60, 4);

    expect(recorder.finish(5)).toEqual([]);
  });

  it("ends held notes when recording stops, and stops listening", () => {
    const { recorder, key, unsubscribe } = startRecorder();
    key("down", 64, 5, 90);

    expect(recorder.finish(9)).toEqual([
      expect.objectContaining({ pitch: 64, startBeat: 5, durationBeats: 4, velocity: 90 }),
    ]);
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it("keeps both notes when a pitch is played again before it is released", () => {
    const { recorder, key } = startRecorder();
    key("down", 60, 1);
    key("down", 60, 3);
    key("up", 60, 4);

    expect(recorder.finish(9)).toEqual([
      expect.objectContaining({ startBeat: 1, durationBeats: 2 }),
      expect.objectContaining({ startBeat: 3, durationBeats: 1 }),
    ]);
  });
});
