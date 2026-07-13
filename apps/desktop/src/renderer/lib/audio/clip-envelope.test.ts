import { describe, expect, it } from "vitest";
import {
  buildClipEnvelopeAutomation,
  clipEnvelopeGainAtBeat,
  envelopeGainAtEventTime,
} from "./clip-envelope";

const SECONDS_PER_BEAT = 0.5;

describe("clipEnvelopeGainAtBeat", () => {
  const clip = {
    durationBeats: 8,
    gain: 1,
    fadeInBeats: 2,
    fadeOutBeats: 2,
  };

  it("is ~0 at beat 0 with fade-in", () => {
    expect(clipEnvelopeGainAtBeat(clip, 0)).toBeCloseTo(0);
  });

  it("is proportional mid fade-in", () => {
    expect(clipEnvelopeGainAtBeat(clip, 1)).toBeCloseTo(0.5);
  });

  it("equals clip gain in sustain", () => {
    expect(clipEnvelopeGainAtBeat(clip, 4)).toBe(1);
    expect(clipEnvelopeGainAtBeat({ ...clip, gain: 1.5 }, 4)).toBe(1.5);
  });

  it("is proportional mid fade-out", () => {
    expect(clipEnvelopeGainAtBeat(clip, 7)).toBeCloseTo(0.5);
  });

  it("is 0 at and after clip duration", () => {
    expect(clipEnvelopeGainAtBeat(clip, 8)).toBeCloseTo(0);
    expect(clipEnvelopeGainAtBeat(clip, 10)).toBe(0);
  });

  it("defaults gain to 1 when undefined", () => {
    expect(clipEnvelopeGainAtBeat({ durationBeats: 4 }, 2)).toBe(1);
  });
});

describe("buildClipEnvelopeAutomation", () => {
  it("builds fade boundaries for a full clip with fades", () => {
    const envelope = buildClipEnvelopeAutomation(
      { durationBeats: 8, gain: 1, fadeInBeats: 1, fadeOutBeats: 1 },
      0,
      8,
      SECONDS_PER_BEAT,
    );

    expect(envelope.initialGain).toBeCloseTo(0);
    expect(envelope.points).toEqual([
      { timeSeconds: 0.5, gain: 1 },
      { timeSeconds: 4, gain: 0 },
    ]);
  });

  it("computes correct initialGain for mid-clip fade-in start", () => {
    const envelope = buildClipEnvelopeAutomation(
      { durationBeats: 8, gain: 1, fadeInBeats: 1, fadeOutBeats: 0 },
      0.5,
      7.5,
      SECONDS_PER_BEAT,
    );

    expect(envelope.initialGain).toBeCloseTo(0.5);
    expect(envelope.points[0]).toEqual({ timeSeconds: 0.25, gain: 1 });
  });

  it("uses unity gain with no fade points when fades are zero", () => {
    const envelope = buildClipEnvelopeAutomation(
      { durationBeats: 4, gain: 0.8 },
      0,
      4,
      SECONDS_PER_BEAT,
    );

    expect(envelope.initialGain).toBe(0.8);
    expect(envelope.points).toEqual([]);
  });

  it("omits fade-out points when playback ends before fade-out", () => {
    const envelope = buildClipEnvelopeAutomation(
      { durationBeats: 8, gain: 1, fadeInBeats: 0, fadeOutBeats: 2 },
      0,
      4,
      SECONDS_PER_BEAT,
    );

    expect(envelope.initialGain).toBe(1);
    expect(envelope.points).toEqual([]);
  });

  it("includes partial fade-out when the play window ends during fade-out", () => {
    const envelope = buildClipEnvelopeAutomation(
      { durationBeats: 8, gain: 1, fadeInBeats: 0, fadeOutBeats: 2 },
      6,
      2,
      SECONDS_PER_BEAT,
    );

    expect(envelope.initialGain).toBeCloseTo(1);
    expect(envelope.points).toEqual([{ timeSeconds: 1, gain: 0 }]);
  });
});

describe("envelopeGainAtEventTime", () => {
  it("matches clipEnvelopeGainAtBeat for event-relative times", () => {
    const clip = { durationBeats: 8, gain: 1, fadeInBeats: 2, fadeOutBeats: 0 };
    const offset = 1;

    expect(envelopeGainAtEventTime(clip, offset, 0.5, SECONDS_PER_BEAT)).toBeCloseTo(
      clipEnvelopeGainAtBeat(clip, offset + 1),
    );
  });
});
