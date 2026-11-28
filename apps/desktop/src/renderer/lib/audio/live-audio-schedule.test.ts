import { describe, expect, it, vi } from "vitest";
import { createDefaultTrackInserts } from "@composer/desktop/shared/track-inserts";
import { createDefaultTrackAutomation } from "@composer/desktop/shared/track-automation";
import type { AudioClip, Project } from "@/lib/project";
import { DEMO_PROJECT } from "@/lib/project/demo";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "@/lib/project/types";
import {
  LIVE_BOUNCE_TIMING_PARITY_TOLERANCE_MS,
  computeAudioClipPlaybackTiming,
  startPlaybackSource,
  timingParityDeltaMs,
  timingWithinLiveBounceParity,
} from "@composer/desktop/shared/audio-clip-playback-timing";
import {
  createDefaultMeterMap,
  createDefaultTempoMap,
} from "@composer/desktop/shared/tempo-meter-map";
import { buildBounceSchedule } from "./bounce-schedule";
import { buildLiveAudioClipSchedule } from "./live-audio-schedule";
import { audioLookaheadScheduleEvent } from "./playback-schedule";

const stretchAlignment = {
  requestedDurationSeconds: 8,
  sourceDurationSeconds: 9,
  requestedDurationBeats: 16,
  driftMs: 1000,
  driftBeats: 1,
  tempoBpm: 120,
  mode: "stretch" as const,
  sourceSecondsPerBeat: 9 / 16,
};

function stretchClip(overrides: Partial<AudioClip> = {}): AudioClip {
  return {
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    id: "clip-a",
    trackId: "trk-a",
    name: "Take",
    startBeat: 4,
    durationBeats: 16,
    assetPath: "assets/take.wav",
    locked: false,
    sourceOffsetBeats: 2,
    alignment: stretchAlignment,
    ...overrides,
  };
}

function stretchProject(
  clip: AudioClip,
  tempo: number,
  lengthBars: number,
): Project {
  return {
    ...DEMO_PROJECT,
    lengthBars,
    tempo,
    tempoMap: createDefaultTempoMap(tempo),
    meterMap: createDefaultMeterMap(DEMO_PROJECT.timeSignature),
    tracks: [
      {
        id: "trk-a",
        name: "A",
        kind: "audio",
        mute: false,
        solo: false,
        volume: 1,
        pan: 0,
        locked: false,
        inserts: createDefaultTrackInserts(),
        automation: createDefaultTrackAutomation(),
        clips: [clip],
      },
    ],
  };
}

function expectedStretchTiming(
  clip: AudioClip,
  event: NonNullable<ReturnType<typeof audioLookaheadScheduleEvent>>,
  tempo: number,
) {
  return computeAudioClipPlaybackTiming({
    sourceOffsetBeats: clip.sourceOffsetBeats,
    timelineOffsetBeats: event.timelineOffsetBeats,
    playDurationBeats: event.playDurationBeats,
    projectTempoBpm: tempo,
    alignment: clip.alignment,
  });
}

describe("buildLiveAudioClipSchedule", () => {
  it("schedules GrainPlayer stretch with rate, offset, and capped output duration", () => {
    const clip = stretchClip({ fadeInBeats: 1, fadeOutBeats: 2 });
    const event = audioLookaheadScheduleEvent(
      clip.startBeat,
      clip.durationBeats,
      0,
      0,
      32,
      32,
      false,
      null,
    );
    expect(event).not.toBeNull();

    const live = buildLiveAudioClipSchedule(clip, event!, 0.5);
    const expected = expectedStretchTiming(clip, event!, 120);
    const source = { playbackRate: 1, start: vi.fn() };

    startPlaybackSource(source, live.timing, 1.25);

    expect(live.timing).toEqual(expected);
    expect(live.timing.playerKind).toBe("grainPlayer");
    expect(source.playbackRate).toBeCloseTo(expected.playbackRate, 8);
    expect(source.start).toHaveBeenCalledWith(
      1.25,
      expected.sourceOffsetSeconds,
      expected.outputDurationSeconds,
    );
  });

  it("keeps regular Player timing for non-stretch clips", () => {
    const clip = stretchClip({ alignment: undefined, sourceOffsetBeats: 1 });
    const event = audioLookaheadScheduleEvent(
      0,
      8,
      0,
      0,
      16,
      16,
      false,
      null,
    );
    const live = buildLiveAudioClipSchedule(clip, event!, 0.5);
    const expected = expectedStretchTiming(clip, event!, 120);
    const source = { playbackRate: 1, start: vi.fn() };

    startPlaybackSource(source, live.timing, 0);

    expect(live.timing).toEqual(expected);
    expect(live.timing.playerKind).toBe("player");
    expect(source.playbackRate).toBe(1);
    expect(source.start).toHaveBeenCalledWith(
      0,
      expected.sourceOffsetSeconds,
      expected.outputDurationSeconds,
    );
  });

  it("caps live stretch output when source tail is shorter than requested timeline", () => {
    const clip = stretchClip({ sourceOffsetBeats: 14, durationBeats: 4, startBeat: 0 });
    const event = audioLookaheadScheduleEvent(0, 4, 0, 0, 32, 32, false, null);
    expect(event).not.toBeNull();

    const live = buildLiveAudioClipSchedule(clip, event!, 0.5);
    const source = { playbackRate: 1, start: vi.fn() };
    startPlaybackSource(source, live.timing, 0);

    expect(live.timing.requestedOutputDurationSeconds).toBe(2);
    expect(live.timing.outputDurationSeconds).toBeLessThan(2);
    expect(source.start).toHaveBeenCalledWith(
      0,
      live.timing.sourceOffsetSeconds,
      live.timing.outputDurationSeconds,
    );
  });

  it("caps live stretch output when playback rate is limited above max", () => {
    const clip = stretchClip({
      sourceOffsetBeats: 0,
      durationBeats: 4,
      alignment: {
        ...stretchAlignment,
        sourceSecondsPerBeat: 60,
      },
    });
    const event = audioLookaheadScheduleEvent(0, 4, 0, 0, 32, 32, false, null);
    expect(event).not.toBeNull();

    const live = buildLiveAudioClipSchedule(clip, event!, 0.5);
    expect(live.timing.playbackRate).toBe(16);
    expect(live.timing.playbackRateLimited).toBe(true);
    expect(live.timing.outputDurationSeconds).toBeCloseTo(9 / 16, 5);
    expect(live.timing.outputDurationSeconds).toBeLessThan(
      live.timing.requestedOutputDurationSeconds,
    );
  });
});

describe("live vs bounce scheduling parity", () => {
  const scenarios = [
    { tempo: 90, startBeat: 0, sourceOffsetBeats: 1.5, durationBeats: 64 },
    { tempo: 120, startBeat: 4, sourceOffsetBeats: 2, durationBeats: 32 },
    { tempo: 140, startBeat: 8, sourceOffsetBeats: 0, durationBeats: 128 },
  ] as const;

  for (const scenario of scenarios) {
    it(`matches bounce events within tolerance at ${scenario.tempo}bpm`, () => {
      const clip = stretchClip({
        startBeat: scenario.startBeat,
        durationBeats: scenario.durationBeats,
        sourceOffsetBeats: scenario.sourceOffsetBeats,
        fadeInBeats: 2,
        fadeOutBeats: 3,
      });
      const secondsPerBeat = 60 / scenario.tempo;
      const projectEndBeat = scenario.startBeat + scenario.durationBeats;
      const liveEvent = audioLookaheadScheduleEvent(
        clip.startBeat,
        clip.durationBeats,
        0,
        0,
        projectEndBeat,
        projectEndBeat,
        false,
        null,
      );
      expect(liveEvent).not.toBeNull();

      const live = buildLiveAudioClipSchedule(clip, liveEvent!, secondsPerBeat);
      const expected = expectedStretchTiming(clip, liveEvent!, scenario.tempo);
      const bounce = buildBounceSchedule(
        stretchProject(clip, scenario.tempo, Math.ceil(projectEndBeat / 4)),
        { ignoreMixAudibility: true },
      ).audioEvents[0]!;

      expect(live.timing).toEqual(expected);
      expect(bounce.sourceOffsetSeconds).toBeCloseTo(expected.sourceOffsetSeconds, 6);
      expect(bounce.outputDurationSeconds).toBeCloseTo(expected.outputDurationSeconds, 6);
      expect(bounce.requestedOutputDurationSeconds).toBeCloseTo(
        expected.requestedOutputDurationSeconds,
        6,
      );
      expect(bounce.playbackRate).toBeCloseTo(expected.playbackRate, 8);
      expect(timingWithinLiveBounceParity(live.timing, {
        playerKind: bounce.playerKind,
        sourceOffsetSeconds: bounce.sourceOffsetSeconds,
        sourceDurationSeconds: bounce.sourceDurationSeconds,
        requestedOutputDurationSeconds: bounce.requestedOutputDurationSeconds,
        outputDurationSeconds: bounce.outputDurationSeconds,
        playbackRate: bounce.playbackRate,
        pitchPreserving: bounce.pitchPreserving,
        playbackRateLimited: bounce.playbackRateLimited,
      })).toBe(true);
      expect(timingParityDeltaMs(live.timing, {
        playerKind: bounce.playerKind,
        sourceOffsetSeconds: bounce.sourceOffsetSeconds,
        sourceDurationSeconds: bounce.sourceDurationSeconds,
        requestedOutputDurationSeconds: bounce.requestedOutputDurationSeconds,
        outputDurationSeconds: bounce.outputDurationSeconds,
        playbackRate: bounce.playbackRate,
        pitchPreserving: bounce.pitchPreserving,
        playbackRateLimited: bounce.playbackRateLimited,
      })).toBeLessThanOrEqual(LIVE_BOUNCE_TIMING_PARITY_TOLERANCE_MS);
    });
  }

  it("preserves timeline fade automation through project clipping", () => {
    const clip = stretchClip({
      startBeat: 0,
      durationBeats: 16,
      fadeInBeats: 4,
      fadeOutBeats: 4,
    });
    const liveEvent = audioLookaheadScheduleEvent(
      0,
      16,
      0,
      0,
      8,
      8,
      false,
      null,
    );
    const live = buildLiveAudioClipSchedule(clip, liveEvent!, 0.5);
    const bounce = buildBounceSchedule(stretchProject(clip, 120, 2), {
      ignoreMixAudibility: true,
    }).audioEvents[0]!;

    expect(live.timing.requestedOutputDurationSeconds).toBe(4);
    expect(live.timing.outputDurationSeconds).toBe(4);
    expect(bounce.requestedOutputDurationSeconds).toBe(4);
    expect(bounce.outputDurationSeconds).toBe(4);
    expect(live.envelope.points.length).toBeGreaterThan(0);
    expect(bounce.points.length).toBe(live.envelope.points.length);
  });

  it("matches tail-clamped stretch timing between live and bounce", () => {
    const clip = stretchClip({ sourceOffsetBeats: 14, durationBeats: 4, startBeat: 0 });
    const liveEvent = audioLookaheadScheduleEvent(0, 4, 0, 0, 32, 32, false, null);
    expect(liveEvent).not.toBeNull();

    const live = buildLiveAudioClipSchedule(clip, liveEvent!, 0.5);
    const bounce = buildBounceSchedule(stretchProject(clip, 120, 8), {
      ignoreMixAudibility: true,
    }).audioEvents[0]!;

    expect(live.timing.outputDurationSeconds).toBeLessThan(
      live.timing.requestedOutputDurationSeconds,
    );
    expect(bounce.outputDurationSeconds).toBeCloseTo(live.timing.outputDurationSeconds, 6);
    expect(bounce.sourceOffsetSeconds).toBeCloseTo(live.timing.sourceOffsetSeconds, 6);
  });
});
