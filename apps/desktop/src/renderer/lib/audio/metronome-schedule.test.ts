import { describe, expect, it } from "vitest";
import { metronomeClicksInWindow } from "./metronome-schedule";

describe("metronomeClicksInWindow", () => {
  it("clicks each beat and accents beat 1", () => {
    const clicks = metronomeClicksInWindow({
      transportOriginBeat: 0,
      fromBeat: 0,
      untilBeat: 8,
      beatsPerBar: 4,
      secondsPerBeat: 0.5,
    });

    expect(clicks.map((click) => click.transportTimeSeconds)).toEqual([
      0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5,
    ]);
    expect(clicks.map((click) => click.accent)).toEqual([
      true, false, false, false, true, false, false, false,
    ]);
  });

  it("accents every beat when the bar is one beat long", () => {
    const clicks = metronomeClicksInWindow({
      transportOriginBeat: 0,
      fromBeat: 0,
      untilBeat: 3,
      beatsPerBar: 1,
      secondsPerBeat: 1,
    });

    expect(clicks.every((click) => click.accent)).toBe(true);
    expect(clicks).toHaveLength(3);
  });

  it("starts on the next beat when playback begins mid-beat", () => {
    const clicks = metronomeClicksInWindow({
      transportOriginBeat: 2.2,
      fromBeat: 2.2,
      untilBeat: 6,
      beatsPerBar: 4,
      secondsPerBeat: 0.5,
    });

    expect(clicks.map((click) => click.accent)).toEqual([false, true, false]);
    expect(clicks[0]?.transportTimeSeconds).toBeCloseTo(0.4);
    expect(clicks[1]?.transportTimeSeconds).toBeCloseTo(0.9);
    expect(clicks[2]?.transportTimeSeconds).toBeCloseTo(1.4);
  });

  it("keeps transport time relative to the segment origin", () => {
    const clicks = metronomeClicksInWindow({
      transportOriginBeat: 16,
      fromBeat: 16,
      untilBeat: 20,
      beatsPerBar: 4,
      secondsPerBeat: 0.5,
    });

    expect(clicks[0]).toEqual({ transportTimeSeconds: 0, accent: true });
    expect(clicks[3]).toEqual({ transportTimeSeconds: 1.5, accent: false });
  });

  it("drops clicks that are already behind the transport", () => {
    const clicks = metronomeClicksInWindow({
      transportOriginBeat: 0,
      fromBeat: 0,
      untilBeat: 4,
      beatsPerBar: 4,
      secondsPerBeat: 0.5,
      minimumTransportTimeSeconds: 1,
    });

    expect(clicks.map((click) => click.transportTimeSeconds)).toEqual([1, 1.5]);
    expect(clicks[0]?.accent).toBe(false);
  });

  it("returns no clicks for an empty or invalid window", () => {
    expect(
      metronomeClicksInWindow({
        transportOriginBeat: 0,
        fromBeat: 4,
        untilBeat: 4,
        beatsPerBar: 4,
        secondsPerBeat: 0.5,
      }),
    ).toEqual([]);
    expect(
      metronomeClicksInWindow({
        transportOriginBeat: 0,
        fromBeat: 0,
        untilBeat: 4,
        beatsPerBar: 0,
        secondsPerBeat: 0.5,
      }),
    ).toEqual([]);
    expect(
      metronomeClicksInWindow({
        transportOriginBeat: 0,
        fromBeat: 0,
        untilBeat: 4,
        beatsPerBar: 4,
        secondsPerBeat: 0,
      }),
    ).toEqual([]);
  });
});
