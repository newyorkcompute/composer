import { describe, expect, it } from "vitest";
import {
  AUTOMATION_SCHEDULE_PARITY_TOLERANCE,
  evaluateAutomationAtBeat,
} from "@composer/song/track-automation";
import type { Track } from "@composer/song/types";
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
    exponentialRampToValueAtTime() {},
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
    inserts: [],
    automation: overrides.automation ?? [],
    clips: [],
    ...overrides,
  } as Track;
}

describe("track automation audio adapter", () => {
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
});
