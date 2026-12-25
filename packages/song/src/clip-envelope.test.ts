import { describe, expect, it } from "vitest";
import {
  buildClipEnvelopeAutomation,
  clipEnvelopeGainAtBeat,
  envelopeGainAtEventTime,
  fadesAfterTrim,
  splitClipEnvelopeAtBeat,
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
      { timeSeconds: 3.5, gain: 1 },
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

  it("includes fade-out hold before the ramp when offset is zero", () => {
    const envelope = buildClipEnvelopeAutomation(
      { durationBeats: 8, gain: 1, fadeInBeats: 0, fadeOutBeats: 2 },
      6,
      2,
      SECONDS_PER_BEAT,
    );

    expect(envelope.initialGain).toBeCloseTo(1);
    expect(envelope.points).toEqual([{ timeSeconds: 1, gain: 0 }]);
  });

  it("includes fade-out hold earlier when fade-out offset is pre-consumed", () => {
    const envelope = buildClipEnvelopeAutomation(
      {
        durationBeats: 8,
        gain: 1,
        fadeInBeats: 0,
        fadeOutBeats: 4,
        fadeOutOffsetBeats: 2,
      },
      0,
      8,
      SECONDS_PER_BEAT,
    );

    expect(envelope.initialGain).toBeCloseTo(2 / 3);
    expect(envelope.points).toEqual([{ timeSeconds: 2, gain: 0 }]);
  });
});

describe("fadesAfterTrim", () => {
  const clip = { durationBeats: 8, fadeInBeats: 2, fadeOutBeats: 2 };
  const trim = (
    original: Parameters<typeof fadesAfterTrim>[0],
    startDelta: number,
    durationBeats: number,
  ) => ({ ...original, ...fadesAfterTrim(original, { startDelta, durationBeats }), durationBeats });

  it("moves whole fades with the edges", () => {
    const trimmed = trim(clip, 1, 5);
    expect(clipEnvelopeGainAtBeat(trimmed, 1)).toBeCloseTo(0.5);
    expect(clipEnvelopeGainAtBeat(trimmed, 4)).toBeCloseTo(0.5);
  });

  it.each([
    ["the first part's end", 1, "left", 0, 0.5],
    ["the last part's start", 1, "right", 0.5, 6.5],
    ["the first part's end", 7, "left", 0, 6.5],
    ["the last part's start", 7, "right", 0.5, 0.5],
  ] as const)("keeps the sound's own fade when trimming %s, split at %d", (_, at, side, delta, length) => {
    const part = splitClipEnvelopeAtBeat(clip, at)![side];
    const trimmed = trim(part, delta, length);
    const offset = delta + (side === "right" ? at : 0);
    for (const beat of [0, length / 2, length - 0.01]) {
      expect(clipEnvelopeGainAtBeat(trimmed, beat)).toBeCloseTo(
        clipEnvelopeGainAtBeat(clip, beat + offset),
      );
    }
  });

  it("puts a whole fade at the end again when a part is made longer", () => {
    const { left, right } = splitClipEnvelopeAtBeat(clip, 7)!;
    for (const part of [left, right]) {
      const longer = trim(part, 0, 10);
      expect(clipEnvelopeGainAtBeat(longer, 7.9)).toBe(1);
      expect(clipEnvelopeGainAtBeat(longer, 9)).toBeCloseTo(0.5);
    }
  });

  it("restores the start of a fade when its clip is pulled out again", () => {
    const { left, right } = splitClipEnvelopeAtBeat(clip, 7)!;
    expect(left.fadeOutBeats).toBe(2);
    const restored = trim(right, -7, 8);
    for (const beat of [5, 6, 7, 7.5]) {
      expect(clipEnvelopeGainAtBeat(restored, beat)).toBeCloseTo(
        clipEnvelopeGainAtBeat({ durationBeats: 8, fadeOutBeats: 2 }, beat),
      );
    }
  });
});

describe("splitClipEnvelopeAtBeat", () => {
  const expectSplitPreservesEnvelope = (
    clip: Parameters<typeof splitClipEnvelopeAtBeat>[0],
    splitBeat: number,
  ) => {
    const split = splitClipEnvelopeAtBeat(clip, splitBeat);
    expect(split).not.toBeNull();
    if (!split) return;

    const boundaryGain = clipEnvelopeGainAtBeat(clip, splitBeat);
    expect(clipEnvelopeGainAtBeat(split.left, splitBeat - 1e-6)).toBeCloseTo(
      boundaryGain,
      5,
    );
    expect(clipEnvelopeGainAtBeat(split.right, 0)).toBeCloseTo(boundaryGain, 5);

    for (const beat of [0, splitBeat / 2, splitBeat - 1e-6]) {
      expect(clipEnvelopeGainAtBeat(split.left, beat)).toBeCloseTo(
        clipEnvelopeGainAtBeat(clip, beat),
        5,
      );
    }
    const rightDuration = clip.durationBeats - splitBeat;
    for (const beat of [0, rightDuration / 2, rightDuration - 1e-6]) {
      expect(clipEnvelopeGainAtBeat(split.right, beat)).toBeCloseTo(
        clipEnvelopeGainAtBeat(clip, splitBeat + beat),
        5,
      );
    }

    const parentWindow = buildClipEnvelopeAutomation(
      clip,
      splitBeat,
      rightDuration,
      SECONDS_PER_BEAT,
    );
    const childWindow = buildClipEnvelopeAutomation(
      split.right,
      0,
      rightDuration,
      SECONDS_PER_BEAT,
    );
    expect(childWindow.initialGain).toBeCloseTo(parentWindow.initialGain, 5);
    expect(childWindow.points).toEqual(parentWindow.points);

    // The first half must not dive to silence at the cut.
    const leftWindow = buildClipEnvelopeAutomation(split.left, 0, splitBeat, SECONDS_PER_BEAT);
    const lastGain = leftWindow.points.at(-1)?.gain ?? leftWindow.initialGain;
    expect(lastGain).toBeCloseTo(boundaryGain, 5);
  };

  it("keeps the fade in place when a clip cut inside it is split again", () => {
    const clip = { durationBeats: 8, fadeOutBeats: 5 };
    const left = splitClipEnvelopeAtBeat(clip, 4)!.left;
    const middle = splitClipEnvelopeAtBeat(left, 2)!.right;
    for (const beat of [0, 0.5, 1, 1.5]) {
      expect(clipEnvelopeGainAtBeat(middle, beat)).toBeCloseTo(
        clipEnvelopeGainAtBeat(clip, beat + 2),
      );
    }
  });

  it("preserves the boundary value when splitting within fade-in", () => {
    const clip = {
      durationBeats: 8,
      gain: 1,
      fadeInBeats: 6,
      fadeOutBeats: 0,
    };
    const split = splitClipEnvelopeAtBeat(clip, 4);

    expect(split?.left).toMatchObject({
      fadeInBeats: 6,
      fadeInOffsetBeats: 0,
    });
    expect(split?.right).toMatchObject({
      fadeInBeats: 2,
      fadeInOffsetBeats: 4,
    });
    expect(clipEnvelopeGainAtBeat(clip, 4)).toBeCloseTo(2 / 3);
    expect(clipEnvelopeGainAtBeat(split!.right, 0)).toBeCloseTo(2 / 3);
    expectSplitPreservesEnvelope(clip, 4);
  });

  it("preserves the boundary value when splitting within fade-out", () => {
    const clip = {
      durationBeats: 8,
      gain: 1,
      fadeInBeats: 0,
      fadeOutBeats: 4,
    };
    const split = splitClipEnvelopeAtBeat(clip, 6);

    expect(split?.right).toMatchObject({
      fadeOutBeats: 2,
      fadeOutOffsetBeats: 2,
      fadeOutAnchorBeats: 0,
    });
    expect(clipEnvelopeGainAtBeat(clip, 6)).toBeCloseTo(0.5);
    expect(clipEnvelopeGainAtBeat(split!.right, 0)).toBeCloseTo(0.5);
    expectSplitPreservesEnvelope(clip, 6);
  });

  it("preserves fade-out precedence and boundary value for overlapping fades", () => {
    const clip = {
      durationBeats: 8,
      gain: 1.5,
      fadeInBeats: 6,
      fadeOutBeats: 5,
    };
    const split = splitClipEnvelopeAtBeat(clip, 4);

    expect(clipEnvelopeGainAtBeat(clip, 4)).toBeCloseTo(1.2);
    expect(clipEnvelopeGainAtBeat(split!.right, 0)).toBeCloseTo(1.2);
    expectSplitPreservesEnvelope(clip, 4);
  });

  it("preserves unity gain and emits no automation for a no-fade split", () => {
    const clip = {
      durationBeats: 8,
      gain: 0.75,
      fadeInBeats: 0,
      fadeOutBeats: 0,
    };
    const split = splitClipEnvelopeAtBeat(clip, 4);

    expect(clipEnvelopeGainAtBeat(split!.left, 2)).toBe(0.75);
    expect(clipEnvelopeGainAtBeat(split!.right, 0)).toBe(0.75);
    expect(buildClipEnvelopeAutomation(split!.right, 0, 4, SECONDS_PER_BEAT)).toEqual({
      initialGain: 0.75,
      points: [],
    });
    expectSplitPreservesEnvelope(clip, 4);
  });

  it("counts a take's loudness match once, before and after a split", () => {
    const clip = {
      durationBeats: 8,
      gain: 0.8,
      take: { gain: 0.5 },
      fadeInBeats: 0,
      fadeOutBeats: 0,
    };
    expect(clipEnvelopeGainAtBeat(clip, 4)).toBeCloseTo(0.4);
    const { left } = splitClipEnvelopeAtBeat(clip, 4)!;
    expect(clipEnvelopeGainAtBeat({ ...clip, ...left }, 1)).toBeCloseTo(0.4);
  });

  it("returns null for invalid split offsets", () => {
    const clip = { durationBeats: 8, gain: 1, fadeInBeats: 2, fadeOutBeats: 2 };
    expect(splitClipEnvelopeAtBeat(clip, 0)).toBeNull();
    expect(splitClipEnvelopeAtBeat(clip, 8)).toBeNull();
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

describe("crossfades", () => {
  const outgoing = {
    durationBeats: 8,
    gain: 0.5,
    crossfadeOut: { beats: 2, curve: "equal-power" as const },
  };
  const incoming = {
    durationBeats: 8,
    gain: 0.5,
    crossfadeIn: { beats: 2, curve: "equal-power" as const },
  };

  it("keeps two different sounds as loud together as apart", () => {
    for (const beat of [0, 0.5, 1, 1.5, 1.999]) {
      const power =
        clipEnvelopeGainAtBeat(outgoing, 6 + beat) ** 2 + clipEnvelopeGainAtBeat(incoming, beat) ** 2;
      expect(power).toBeCloseTo(0.25);
    }
  });

  it("adds up to the clip's own gain when both play the same sound", () => {
    const sameSound = { beats: 2, curve: "equal-gain" as const };
    for (const beat of [0, 0.5, 1, 1.5]) {
      const total =
        clipEnvelopeGainAtBeat({ ...outgoing, crossfadeOut: sameSound }, 6 + beat) +
        clipEnvelopeGainAtBeat({ ...incoming, crossfadeIn: sameSound }, beat);
      expect(total).toBeCloseTo(0.5);
    }
  });

  it("schedules the curve, from full to silent", () => {
    const { initialGain, points } = buildClipEnvelopeAutomation(outgoing, 0, 8, SECONDS_PER_BEAT);
    expect(initialGain).toBe(0.5);
    expect(points[0]).toEqual({ timeSeconds: 3, gain: 0.5 });
    expect(points.find(({ timeSeconds }) => timeSeconds === 3.5)?.gain).toBeCloseTo(0.5 * Math.SQRT1_2);
    expect(points.at(-1)).toEqual({ timeSeconds: 4, gain: 0 });
  });

  it("starts partway up when playback joins inside a crossfade", () => {
    const { initialGain, points } = buildClipEnvelopeAutomation(incoming, 1, 7, SECONDS_PER_BEAT);
    expect(initialGain).toBeCloseTo(0.5 * Math.SQRT1_2);
    expect(points.at(-1)).toEqual({ timeSeconds: 0.5, gain: 0.5 });
  });
});
