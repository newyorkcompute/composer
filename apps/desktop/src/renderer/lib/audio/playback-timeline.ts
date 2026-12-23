import {
  normalizeBeatToCycle,
  playbackScheduleHorizonBeat,
  type CycleBeatRange,
} from "./playback-cycle";

/**
 * How the transport clock maps onto project beats. The clock only runs forward; with a
 * cycle, the same beats come round again as consecutive passes.
 */
export interface PlaybackTimeline {
  startBeat: number;
  /** Transport time at which `startBeat` plays. */
  startSeconds: number;
  secondsPerBeat: number;
  projectEndBeat: number;
  cycleRange: CycleBeatRange | null;
}

/** A stretch of one pass to schedule. */
export interface ScheduleWindow {
  /** Where the pass begins, and the transport time it begins at. */
  originBeat: number;
  originSeconds: number;
  fromBeat: number;
  untilBeat: number;
  /** Where the pass ends; nothing sounds beyond it. */
  endBeat: number;
}

const WINDOW_EPSILON_SECONDS = 1e-9;

/** Beat at which the current pass ends: the cycle end, or else the project end. */
export function timelinePassEndBeat(timeline: PlaybackTimeline): number {
  const { startBeat, cycleRange, projectEndBeat } = timeline;
  return playbackScheduleHorizonBeat(
    startBeat,
    cycleRange !== null,
    cycleRange,
    projectEndBeat,
  );
}

/** Transport time at which playback ends; a cycle never does. */
export function timelineEndSeconds(timeline: PlaybackTimeline): number {
  if (timeline.cycleRange) return Infinity;
  const beats = timelinePassEndBeat(timeline) - timeline.startBeat;
  return timeline.startSeconds + beats * timeline.secondsPerBeat;
}

/** Like `timelineBeatAt`, but counting on past the cycle end instead of jumping back. */
export function timelineUnwrappedBeatAt(timeline: PlaybackTimeline, seconds: number): number {
  const elapsedSeconds = Math.max(0, seconds - timeline.startSeconds);
  return timeline.startBeat + elapsedSeconds / timeline.secondsPerBeat;
}

/** Project beat playing at a transport time. */
export function timelineBeatAt(timeline: PlaybackTimeline, seconds: number): number {
  const beat = timelineUnwrappedBeatAt(timeline, seconds);
  if (!timeline.cycleRange || beat < timeline.cycleRange.endBeat) return beat;
  return normalizeBeatToCycle(beat, timeline.cycleRange);
}

/** Split a span of transport time into the passes it covers. */
export function timelineWindows(
  timeline: PlaybackTimeline,
  fromSeconds: number,
  untilSeconds: number,
): ScheduleWindow[] {
  const { startBeat, startSeconds, secondsPerBeat, cycleRange } = timeline;
  const endBeat = timelinePassEndBeat(timeline);
  const firstEndSeconds = startSeconds + (endBeat - startBeat) * secondsPerBeat;
  const windows: ScheduleWindow[] = [];

  const addPass = (originBeat: number, originSeconds: number) => {
    const passEndSeconds = originSeconds + (endBeat - originBeat) * secondsPerBeat;
    const from = Math.max(fromSeconds, originSeconds);
    const until = Math.min(untilSeconds, passEndSeconds);
    if (until - from <= WINDOW_EPSILON_SECONDS) return;
    windows.push({
      originBeat,
      originSeconds,
      fromBeat: originBeat + (from - originSeconds) / secondsPerBeat,
      untilBeat: originBeat + (until - originSeconds) / secondsPerBeat,
      endBeat,
    });
  };

  addPass(startBeat, startSeconds);
  if (!cycleRange) return windows;

  // Each pass is placed from the first one, so rounding never adds up over many passes.
  const passSeconds = (cycleRange.endBeat - cycleRange.startBeat) * secondsPerBeat;
  let pass = Math.max(0, Math.floor((fromSeconds - firstEndSeconds) / passSeconds));
  for (; firstEndSeconds + pass * passSeconds < untilSeconds; pass += 1) {
    addPass(cycleRange.startBeat, firstEndSeconds + pass * passSeconds);
  }
  return windows;
}
