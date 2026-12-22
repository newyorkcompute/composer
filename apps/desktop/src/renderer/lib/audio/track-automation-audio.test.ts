import { describe, expect, it } from "vitest";
import {
  AUTOMATION_SCHEDULE_PARITY_TOLERANCE,
  evaluateAutomationAtBeat,
  MAX_AUTOMATION_POINTS_PER_LANE,
  MAX_AUTOMATION_SCHEDULE_POINTS,
} from "@composer/desktop/shared/track-automation";
import type { Track } from "@/lib/project/types";
import {
  applyTrackAutomationSchedule,
  evaluateCapturedAutomationAtTime,
  type AppliedAutomationEvent,
  type ToneLikeParam,
} from "./track-automation-audio";

function createMockParam(initial = 1): ToneLikeParam & {
  calls: AppliedAutomationEvent[];
} {
  const calls: AppliedAutomationEvent[] = [];
  return {
    value: initial,
    cancelScheduledValues() {},
    cancelAndHoldAtTime(time: number) {
      calls.push({
        kind: "volume",
        method: "cancelAndHoldAtTime",
        time,
        value: this.value,
      });
    },
    setValueAtTime(value: number, time: number) {
      this.value = value;
      calls.push({
        kind: "volume",
        method: "setValueAtTime",
        time,
        value,
      });
    },
    linearRampToValueAtTime(value: number, time: number) {
      calls.push({
        kind: "volume",
        method: "linearRampToValueAtTime",
        time,
        value,
      });
    },
    calls,
  };
}

function trackWithAutomation(
  overrides: Partial<Track> & {
    automation?: Track["automation"];
    volume?: number;
    pan?: number;
  } = {},
): Track {
  return {
    id: "trk-test",
    name: "Test",
    kind: "midi",
    instrumentId: "square-lead",
    mute: false,
    solo: false,
    volume: overrides.volume ?? 0.8,
    pan: overrides.pan ?? 0,
    locked: false,
    inserts: {
      eq: { bypass: true, lowDb: 0, midDb: 0, highDb: 0 },
      compressor: {
        bypass: true,
        thresholdDb: -18,
        ratio: 3,
        attackSeconds: 0.01,
        releaseSeconds: 0.2,
        kneeDb: 6,
      },
      reverb: { bypass: true, decaySeconds: 1.2, preDelaySeconds: 0.01, wet: 0.2 },
    },
    automation: overrides.automation ?? [],
    clips: [],
    ...overrides,
  } as Track;
}

describe("track automation audio adapter", () => {
  it("schedules volume in physical linear units without dB conversion", () => {
    const volumeParam = createMockParam(1);
    const panParam = createMockParam(0);
    const track = trackWithAutomation({
      volume: 0.8,
      automation: [
        {
          target: "track.volume",
          enabled: true,
          interpolation: "linear",
          points: [
            { id: "p1", beat: 0, value: 0.5 },
            { id: "p2", beat: 4, value: 1.5 },
          ],
        },
      ],
    });

    const events = applyTrackAutomationSchedule({
      volumeParam,
      panParam,
      track,
      windowStartBeat: 0,
      windowEndBeat: 8,
      secondsPerBeat: 0.5,
      audioStartTime: 1,
    });

    const volumeEvents = events.filter((event) => event.kind === "volume");
    expect(volumeEvents[0]?.value).toBe(0.5);
    expect(volumeEvents.some((event) => event.value === 1.5)).toBe(true);
    expect(volumeEvents.every((event) => event.value >= 0 && event.value <= 2)).toBe(true);
  });

  it("uses static base before first point, exact points, interpolation, and hold after last", () => {
    const lane = {
      target: "track.volume" as const,
      enabled: true,
      interpolation: "linear" as const,
      points: [
        { id: "p1", beat: 4, value: 0.5 },
        { id: "p2", beat: 8, value: 1.5 },
      ],
    };
    const track = trackWithAutomation({ volume: 0.8, automation: [lane] });
    const volumeParam = createMockParam(1);
    const panParam = createMockParam(0);
    const secondsPerBeat = 0.5;
    const audioStartTime = 2;

    const events = applyTrackAutomationSchedule({
      volumeParam,
      panParam,
      track,
      windowStartBeat: 0,
      windowEndBeat: 12,
      secondsPerBeat,
      audioStartTime,
    });

    const expectedSamples = [
      { beat: 0, time: audioStartTime },
      { beat: 2, time: audioStartTime + 2 * secondsPerBeat },
      { beat: 4, time: audioStartTime + 4 * secondsPerBeat },
      { beat: 6, time: audioStartTime + 6 * secondsPerBeat },
      { beat: 10, time: audioStartTime + 10 * secondsPerBeat },
    ];

    for (const sample of expectedSamples) {
      const expected = evaluateAutomationAtBeat({
        lane,
        baseValue: track.volume,
        beat: sample.beat,
      });
      const captured = evaluateCapturedAutomationAtTime(
        events,
        "volume",
        sample.time,
        track.volume,
      );
      const diff = Math.abs(captured - expected);
      expect(diff).toBeLessThanOrEqual(
        AUTOMATION_SCHEDULE_PARITY_TOLERANCE,
      );
    }
  });

  it("evaluates disabled and empty lanes at the static base", () => {
    const track = trackWithAutomation({
      volume: 0.7,
      pan: -0.25,
      automation: [
        {
          target: "track.volume",
          enabled: false,
          interpolation: "linear",
          points: [{ id: "p1", beat: 0, value: 0.2 }],
        },
      ],
    });
    const events = applyTrackAutomationSchedule({
      volumeParam: createMockParam(1),
      panParam: createMockParam(0),
      track,
      windowStartBeat: 0,
      windowEndBeat: 4,
      secondsPerBeat: 0.5,
      audioStartTime: 0,
    });
    expect(evaluateCapturedAutomationAtTime(events, "volume", 1, 0)).toBe(0.7);
    expect(evaluateCapturedAutomationAtTime(events, "pan", 1, 0)).toBe(-0.25);
  });

  it("matches live and bounce capture paths for identical schedule inputs", () => {
    const track = trackWithAutomation({
      volume: 0.9,
      pan: 0.1,
      automation: [
        {
          target: "track.volume",
          enabled: true,
          interpolation: "linear",
          points: [
            { id: "p1", beat: 1, value: 0.4 },
            { id: "p2", beat: 3, value: 1.2 },
          ],
        },
        {
          target: "track.pan",
          enabled: true,
          interpolation: "linear",
          points: [{ id: "p3", beat: 2, value: -0.5 }],
        },
      ],
    });

    const liveEvents = applyTrackAutomationSchedule({
      volumeParam: createMockParam(1),
      panParam: createMockParam(0),
      track,
      windowStartBeat: 0,
      windowEndBeat: 4,
      secondsPerBeat: 0.5,
      audioStartTime: 1.5,
    });

    const bounceEvents = applyTrackAutomationSchedule({
      volumeParam: createMockParam(1),
      panParam: createMockParam(0),
      track,
      windowStartBeat: 0,
      windowEndBeat: 4,
      secondsPerBeat: 0.5,
      audioStartTime: 0,
    });

    expect(liveEvents.filter((event) => event.kind === "volume").map((event) => event.value)).toEqual(
      bounceEvents.filter((event) => event.kind === "volume").map((event) => event.value),
    );
    expect(liveEvents.filter((event) => event.kind === "pan").map((event) => event.value)).toEqual(
      bounceEvents.filter((event) => event.kind === "pan").map((event) => event.value),
    );
  });

  it("respects tempo without changing beat-domain values", () => {
    const track = trackWithAutomation({
      automation: [
        {
          target: "track.volume",
          enabled: true,
          interpolation: "linear",
          points: [
            { id: "p1", beat: 2, value: 0.6 },
            { id: "p2", beat: 6, value: 1.1 },
          ],
        },
      ],
    });

    const slow = applyTrackAutomationSchedule({
      volumeParam: createMockParam(1),
      panParam: createMockParam(0),
      track,
      windowStartBeat: 0,
      windowEndBeat: 8,
      secondsPerBeat: 0.6666666667,
      audioStartTime: 0,
    });
    const fast = applyTrackAutomationSchedule({
      volumeParam: createMockParam(1),
      panParam: createMockParam(0),
      track,
      windowStartBeat: 0,
      windowEndBeat: 8,
      secondsPerBeat: 0.4285714286,
      audioStartTime: 0,
    });

    const slowRamp = slow.find(
      (event) => event.kind === "volume" && event.method === "linearRampToValueAtTime",
    );
    const fastRamp = fast.find(
      (event) => event.kind === "volume" && event.method === "linearRampToValueAtTime",
    );
    expect(slowRamp?.value).toBe(fastRamp?.value);
    expect((slowRamp?.time ?? 0) / (fastRamp?.time ?? 1)).toBeCloseTo(1.5555555556, 3);
  });

  it("bounds schedule output for dense lanes", () => {
    const track = trackWithAutomation({
      automation: [
        {
          target: "track.volume",
          enabled: true,
          interpolation: "linear",
          points: Array.from({ length: MAX_AUTOMATION_POINTS_PER_LANE }, (_, index) => ({
            id: `p-${index}`,
            beat: index,
            value: 1,
          })),
        },
      ],
    });
    const events = applyTrackAutomationSchedule({
      volumeParam: createMockParam(1),
      panParam: createMockParam(0),
      track,
      windowStartBeat: 0,
      windowEndBeat: MAX_AUTOMATION_POINTS_PER_LANE,
      secondsPerBeat: 1,
      audioStartTime: 0,
    });
    const volumeRamps = events.filter(
      (event) => event.kind === "volume" && event.method === "linearRampToValueAtTime",
    );
    expect(volumeRamps.length).toBeLessThanOrEqual(MAX_AUTOMATION_SCHEDULE_POINTS);
    const times = volumeRamps.map((event) => event.time);
    expect(new Set(times).size).toBe(times.length);
  });
});
