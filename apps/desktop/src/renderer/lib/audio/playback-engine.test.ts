import { describe, expect, it } from "vitest";
import { midiNotesForPlayback, playbackEngine } from "./playback-engine";

describe("playbackEngine queries", () => {
  it("exposes playing state and current beat without subscribing", () => {
    expect(typeof playbackEngine.isPlaying()).toBe("boolean");
    expect(typeof playbackEngine.getCurrentBeat()).toBe("number");
    expect(Number.isFinite(playbackEngine.getCurrentBeat())).toBe(true);
  });

  it("returns null meter reads for unknown tracks", () => {
    expect(playbackEngine.readTrackWaveform("missing-track")).toBeNull();
    expect(playbackEngine.getTrackMeterLevels("missing-track")).toBeNull();
    expect(playbackEngine.advanceTrackMeter("missing-track", 16)).toBe(false);
    expect(playbackEngine.isTrackAudibleById("missing-track")).toBe(false);
  });

  it("expands looped MIDI clips before playback scheduling", () => {
    const notes = midiNotesForPlayback({
      id: "clip-loop-playback",
      trackId: "trk",
      name: "Loop",
      startBeat: 0,
      durationBeats: 8,
      loopLengthBeats: 4,
      locked: false,
      notes: [{ id: "n1", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 100 }],
    });

    expect(notes.map((note) => note.startBeat)).toEqual([0, 4]);
  });
});
