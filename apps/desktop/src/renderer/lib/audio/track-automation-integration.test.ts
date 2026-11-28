import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const transport = vi.hoisted(() => ({
  bpm: { value: 120 },
  seconds: 0,
  position: 0,
  stop: vi.fn(),
  cancel: vi.fn(),
  start: vi.fn(),
  schedule: vi.fn(() => 1),
  clear: vi.fn(),
}));

vi.mock("tone", () => {
  let nodeCounter = 0;
  function toneId(kind: string): string {
    return `${kind}-${nodeCounter++}`;
  }

  class MockVolume {
    id = toneId("Volume");
    volume = { value: 0 };
    constructor(_db?: number) {}
    connect() {
      return this;
    }
    toDestination() {
      return this;
    }
    dispose() {}
  }

  class MockPanner {
    id = toneId("Panner");
    pan = {
      value: 0,
      cancelScheduledValues: vi.fn(),
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
    };
    constructor(pan = 0) {
      this.pan.value = pan;
    }
    connect() {
      return this;
    }
    dispose() {}
  }

  class MockEffect {
    id = toneId("Effect");
    connect() {
      return this;
    }
    disconnect() {}
    dispose() {}
  }

  return {
    Volume: MockVolume,
    Panner: MockPanner,
    EQ3: class extends MockEffect {
      low = { value: 0 };
      mid = { value: 0 };
      high = { value: 0 };
    },
    Compressor: class extends MockEffect {
      threshold = { value: 0 };
      ratio = { value: 1 };
      attack = { value: 0.01 };
      release = { value: 0.2 };
      knee = { value: 6 };
    },
    Reverb: class extends MockEffect {
      decay = 1;
      preDelay = 0;
      wet = { value: 0 };
      ready = Promise.resolve();
      generate = vi.fn().mockResolvedValue(undefined);
    },
    Gain: class {
      id = toneId("Gain");
      gain = {
        cancelScheduledValues: vi.fn(),
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
      };
      connect() {
        return this;
      }
      disconnect() {}
      dispose() {}
    },
    PolySynth: class {
      connect() {
        return this;
      }
      triggerAttackRelease() {}
      releaseAll() {}
      dispose() {}
    },
    MembraneSynth: class {
      connect() {
        return this;
      }
      triggerAttackRelease() {}
      triggerRelease() {}
      dispose() {}
    },
    NoiseSynth: class {
      connect() {
        return this;
      }
      triggerAttackRelease() {}
      triggerRelease() {}
      dispose() {}
    },
    Analyser: class {
      connect() {
        return this;
      }
      getValue() {
        return new Float32Array(256);
      }
      dispose() {}
    },
    Synth: class {},
    Frequency: vi.fn((value: number | string) => ({
      toFrequency: () => (typeof value === "number" ? value : 440),
      toNote: () => "C4",
    })),
    getTransport: () => transport,
    gainToDb: (gain: number) => gain,
    now: () => 0,
    start: vi.fn().mockResolvedValue(undefined),
  };
});

import {
  AUTOMATION_SCHEDULE_PARITY_TOLERANCE,
  buildTrackAutomationSchedule,
  evaluateAutomationAtBeat,
  MAX_AUTOMATION_POINTS_PER_LANE,
  MAX_AUTOMATION_SCHEDULE_POINTS,
} from "@composer/desktop/shared/track-automation";
import { cloneProject, barsToBeats } from "@/lib/project";
import {
  createDefaultTempoMap,
  normalizeTempoMap,
  projectLengthBeats,
  secondsFromOriginToBeat,
} from "@composer/desktop/shared/tempo-meter-map";
import { DEMO_PROJECT } from "@/lib/project/demo";
import { buildBounceSchedule } from "./bounce-schedule";
import { testCaptureBounceTrackAutomationEventsFromSchedule } from "./bounce-engine";
import { playbackEngine } from "./playback-engine";
import { PlaybackResourceCache } from "./playback-resources";
import { playbackScheduleHorizonBeat } from "./playback-cycle";
import {
  captureLiveTrackAutomationEvents,
  evaluateCapturedAutomationAtTime,
  normalizeAutomationEvents,
  type NormalizedAutomationEvent,
} from "./track-automation-audio";

function volumeLane(points: Array<{ id: string; beat: number; value: number }>) {
  return {
    target: "track.volume" as const,
    enabled: true,
    interpolation: "linear" as const,
    points,
  };
}

function eventsMatchWithinTolerance(
  left: readonly NormalizedAutomationEvent[],
  right: readonly NormalizedAutomationEvent[],
): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index]!;
    const b = right[index]!;
    if (a.kind !== b.kind || a.method !== b.method) return false;
    if (Math.abs(a.timeSeconds - b.timeSeconds) > AUTOMATION_SCHEDULE_PARITY_TOLERANCE) {
      return false;
    }
    if (Math.abs(a.value - b.value) > AUTOMATION_SCHEDULE_PARITY_TOLERANCE) return false;
  }
  return true;
}

describe("track automation integration", () => {
  beforeEach(() => {
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    playbackEngine.loadProject(cloneProject(DEMO_PROJECT));
  });

  afterEach(() => {
    playbackEngine.stop();
    vi.unstubAllGlobals();
  });

  it("maps 90/120/140 BPM to exact event time matrix from shared schedule", () => {
    const lane = volumeLane([
      { id: "p1", beat: 2, value: 0.6 },
      { id: "p2", beat: 6, value: 1.1 },
    ]);
    for (const secondsPerBeat of [60 / 90, 60 / 120, 60 / 140]) {
      const schedule = buildTrackAutomationSchedule({
        lane,
        baseValue: 0.8,
        windowStartBeat: 0,
        windowEndBeat: 8,
        secondsPerBeat,
      });
      expect(schedule.points.map((point) => [point.timeSeconds, point.method])).toEqual([
        [2 * secondsPerBeat, "set"],
        [6 * secondsPerBeat, "linear"],
      ]);
    }
  });

  it("starts mid-segment with interpolated initial and linear ramp to next point", () => {
    const lane = volumeLane([
      { id: "p1", beat: 4, value: 0.5 },
      { id: "p2", beat: 8, value: 1.5 },
    ]);
    const secondsPerBeat = 0.5;
    const audioStartTime = 3;
    const events = captureLiveTrackAutomationEvents({
      track: { volume: 0.8, pan: 0, automation: [lane] },
      windowStartBeat: 6,
      windowEndBeat: 10,
      secondsPerBeat,
      audioStartTime,
    });
    expect(evaluateCapturedAutomationAtTime(events, "volume", audioStartTime, 0)).toBeCloseTo(1, 6);
    expect(
      evaluateCapturedAutomationAtTime(events, "volume", audioStartTime + 2 * secondsPerBeat, 0),
    ).toBeCloseTo(1.5, 6);
  });

  it("uses cycle window start/end and wrap horizon for scheduling bounds", () => {
    const project = cloneProject(DEMO_PROJECT);
    project.tracks[0].automation = [
      volumeLane([
        { id: "p1", beat: 4, value: 0.4 },
        { id: "p2", beat: 12, value: 1.2 },
      ]),
    ];
    playbackEngine.loadProject(project);
    const cycleRange = { startBeat: 8, endBeat: 16 };
    const horizon = playbackScheduleHorizonBeat(
      8,
      true,
      cycleRange,
      barsToBeats(project.lengthBars, project.timeSignature),
    );
    const events = playbackEngine.testCaptureTrackAutomationEvents({
      trackId: project.tracks[0].id,
      windowStartBeat: 8,
      windowEndBeat: horizon,
      audioStartTime: 1.25,
    });
    expect(events).not.toBeNull();
    const normalized = normalizeAutomationEvents(events!, 1.25).filter(
      (event) => event.kind === "volume",
    );
    expect(normalized[0]?.value).toBeCloseTo(0.8, 6);
    expect(normalized.some((event) => event.method === "linearRampToValueAtTime")).toBe(true);
  });

  it("reschedules static fader baseline while playing without resource restart", () => {
    const beginSession = vi.spyOn(PlaybackResourceCache.prototype, "beginSession");
    const pruneToActiveClips = vi.spyOn(PlaybackResourceCache.prototype, "pruneToActiveClips");
    const project = cloneProject(DEMO_PROJECT);
    project.tracks[0].automation = [volumeLane([{ id: "p1", beat: 8, value: 0.4 }])];
    playbackEngine.loadProject(project);
    beginSession.mockClear();
    pruneToActiveClips.mockClear();
    void playbackEngine.play(project, 0);
    beginSession.mockClear();
    pruneToActiveClips.mockClear();

    const next = cloneProject(project);
    next.tracks[0].volume = 0.35;
    playbackEngine.applyMix(next);

    expect(beginSession).not.toHaveBeenCalled();
    expect(pruneToActiveClips).not.toHaveBeenCalled();

    const events = playbackEngine.testCaptureTrackAutomationEvents({
      trackId: next.tracks[0].id,
      windowStartBeat: 0,
      windowEndBeat: 16,
      audioStartTime: 0,
    });
    expect(events?.find((event) => event.method === "setValueAtTime")?.value).toBe(0.35);
  });

  it("keeps automation scheduled under mute and reveals current value on unmute", () => {
    const lane = volumeLane([
      { id: "p1", beat: 0, value: 0.5 },
      { id: "p2", beat: 4, value: 1.5 },
    ]);
    const project = cloneProject(DEMO_PROJECT);
    project.tracks[0].automation = [lane];
    project.tracks[0].mute = true;
    playbackEngine.loadProject(project);

    const mutedEvents = playbackEngine.testCaptureTrackAutomationEvents({
      trackId: project.tracks[0].id,
      windowStartBeat: 0,
      windowEndBeat: 8,
      audioStartTime: 2,
    });
    expect(mutedEvents?.some((event) => event.kind === "volume")).toBe(true);

    const sampleTime = 2 + 2 * (60 / project.tempo);
    expect(evaluateCapturedAutomationAtTime(mutedEvents!, "volume", sampleTime, 0)).toBeCloseTo(
      evaluateAutomationAtBeat({ lane, baseValue: project.tracks[0].volume, beat: 2 }),
      6,
    );
  });

  it("matches live playback capture to bounce capture for method/time/value parity", () => {
    const project = cloneProject(DEMO_PROJECT);
    project.tracks[0].automation = [
      volumeLane([
        { id: "p1", beat: 2, value: 0.55 },
        { id: "p2", beat: 6, value: 1.25 },
      ]),
      {
        target: "track.pan",
        enabled: true,
        interpolation: "linear",
        points: [{ id: "p3", beat: 4, value: -0.4 }],
      },
    ];
    playbackEngine.loadProject(project);
    const schedule = buildBounceSchedule(project);

    const liveEvents = playbackEngine.testCaptureTrackAutomationEvents({
      trackId: project.tracks[0].id,
      windowStartBeat: 0,
      windowEndBeat: schedule.projectEndBeat,
      audioStartTime: 1.75,
    })!;
    const bounceEvents = testCaptureBounceTrackAutomationEventsFromSchedule(
      schedule,
      project.tracks[0].id,
    )!;

    const liveNormalized = normalizeAutomationEvents(liveEvents, 1.75);
    const bounceNormalized = normalizeAutomationEvents(bounceEvents, 0);
    expect(eventsMatchWithinTolerance(liveNormalized, bounceNormalized)).toBe(true);
  });

  it("holds final gain and pan across bounce reverb tail via projectEndBeat", () => {
    const project = cloneProject(DEMO_PROJECT);
    project.tracks[0].automation = [volumeLane([{ id: "p1", beat: 4, value: 0.35 }])];
    project.tracks[0].inserts.reverb = {
      ...project.tracks[0].inserts.reverb,
      bypass: false,
      decaySeconds: 2.5,
    };
    const schedule = buildBounceSchedule(project);
    expect(schedule.reverbTailSeconds).toBeGreaterThan(0);

    const events = testCaptureBounceTrackAutomationEventsFromSchedule(
      schedule,
      project.tracks[0].id,
    )!;
    expect(evaluateCapturedAutomationAtTime(events, "volume", schedule.durationSeconds, 0)).toBeCloseTo(
      0.35,
      6,
    );
  });

  it("places bounce automation on the tempo map timeline", () => {
    const tempoMap = normalizeTempoMap(
      [
        { id: "a", beat: 0, bpm: 120 },
        { id: "b", beat: 4, bpm: 60 },
      ],
      120,
    );
    const project = cloneProject(DEMO_PROJECT);
    project.tempoMap = tempoMap;
    project.tracks[0].automation = [
      volumeLane([{ id: "p1", beat: 8, value: 0.5 }]),
    ];
    const schedule = buildBounceSchedule(project);
    const events = testCaptureBounceTrackAutomationEventsFromSchedule(
      schedule,
      project.tracks[0].id,
    )!;
    const step = events.find(
      (event) =>
        event.kind === "volume" &&
        event.method === "setValueAtTime" &&
        event.value === 0.5,
    );
    expect(step?.time).toBeCloseTo(6, 5);
    expect(step?.time).not.toBeCloseTo(4, 2);
  });

  it("bounds AudioParam calls for max lane points", () => {
    const project = cloneProject(DEMO_PROJECT);
    project.tracks[0].automation = [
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
    ];
    const schedule = buildBounceSchedule(project);
    const events = testCaptureBounceTrackAutomationEventsFromSchedule(
      schedule,
      project.tracks[0].id,
    )!;
    const volumeEvents = events.filter(
      (event) => event.kind === "volume" && event.method !== "cancelScheduledValues",
    );
    expect(volumeEvents.length).toBeLessThanOrEqual(MAX_AUTOMATION_SCHEDULE_POINTS + 1);
  });

  it("cancels stale automation on stop and project switch", () => {
    const project = cloneProject(DEMO_PROJECT);
    project.tracks[0].automation = [volumeLane([{ id: "p1", beat: 4, value: 0.4 }])];
    playbackEngine.loadProject(project);
    playbackEngine.testCaptureTrackAutomationEvents({
      trackId: project.tracks[0].id,
      windowStartBeat: 0,
      windowEndBeat: 8,
      audioStartTime: 0,
    });
    playbackEngine.stop();

    const nextProject = cloneProject(DEMO_PROJECT);
    nextProject.id = "other-project";
    nextProject.tracks[0].volume = 0.2;
    playbackEngine.loadProject(nextProject);

    const events = playbackEngine.testCaptureTrackAutomationEvents({
      trackId: nextProject.tracks[0].id,
      windowStartBeat: 0,
      windowEndBeat: 4,
      audioStartTime: 0,
    });
    expect(events?.[0]?.method).toBe("cancelScheduledValues");
    expect(events?.find((event) => event.method === "setValueAtTime")?.value).toBe(0.2);
  });
});

describe("bounce schedule projectEndBeat", () => {
  it("uses explicit projectEndBeat for floating tempos", () => {
    const project = cloneProject(DEMO_PROJECT);
    project.tempo = 128.5;
    project.tempoMap = createDefaultTempoMap(128.5);
    project.lengthBars = 3;
    const schedule = buildBounceSchedule(project);
    const expectedEndBeat = projectLengthBeats(project.lengthBars, project.meterMap);
    expect(schedule.projectEndBeat).toBe(expectedEndBeat);
    expect(schedule.projectEndBeat).toBe(
      barsToBeats(project.lengthBars, project.timeSignature),
    );
    expect(schedule.secondsPerBeat).toBeCloseTo(60 / 128.5, 8);
    expect(schedule.durationSeconds - schedule.reverbTailSeconds).toBeCloseTo(
      secondsFromOriginToBeat(project.tempoMap, schedule.projectEndBeat),
      8,
    );
  });
});
