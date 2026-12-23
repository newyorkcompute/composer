import type { AudioClipAlignment } from "./audio-clip-alignment";
import {
  beatsToDurationSeconds,
  SUPPORTED_STRETCH_PLAYBACK_RATE_MAX,
  SUPPORTED_STRETCH_PLAYBACK_RATE_MIN,
} from "./audio-clip-alignment";

/** Live schedule and offline bounce must agree within this window. */
export const LIVE_BOUNCE_TIMING_PARITY_TOLERANCE_MS = 0.5;

export {
  SUPPORTED_STRETCH_PLAYBACK_RATE_MAX,
  SUPPORTED_STRETCH_PLAYBACK_RATE_MIN,
  isStretchPlaybackRateSupported,
  isStretchSupportedAtTempo,
  stretchPlaybackRateAtTempo,
} from "./audio-clip-alignment";

/** Below about 1 ms of drift in 10 minutes, so not worth stretching. */
const NATURAL_RATE_TOLERANCE = 1e-6;
const MIN_PLAYBACK_RATE = SUPPORTED_STRETCH_PLAYBACK_RATE_MIN;
const MAX_PLAYBACK_RATE = SUPPORTED_STRETCH_PLAYBACK_RATE_MAX;

export interface AudioClipPlaybackTiming {
  sourceOffsetSeconds: number;
  sourceDurationSeconds: number;
  /** Timeline-requested wall-clock output before source/rate caps. */
  requestedOutputDurationSeconds: number;
  /** Achievable wall-clock output passed to Player.start. */
  outputDurationSeconds: number;
  playbackRate: number;
  /** True when tempo forced the stretch rate outside supported bounds. */
  playbackRateLimited: boolean;
}

export interface AudioClipPlaybackTimingInput {
  sourceOffsetBeats: number;
  timelineOffsetBeats: number;
  playDurationBeats: number;
  projectTempoBpm: number;
  alignment?: AudioClipAlignment;
  /** Set for reversed clips, whose rendered audio runs from here back to the file's start. */
  reversedFromBeats?: number;
}

/** How much faster than recorded a clip plays at this tempo; 1 needs no stretching. */
export function resolveAudioClipStretchRate(
  alignment: AudioClipAlignment | undefined,
  tempoBpm: number,
): number {
  if (alignment?.mode !== "stretch") return 1;
  const { rate } = clampPlaybackRate(
    alignment.sourceSecondsPerBeat / projectSecondsPerBeat(tempoBpm),
  );
  return Math.abs(rate - 1) < NATURAL_RATE_TOLERANCE ? 1 : rate;
}

export function projectSecondsPerBeat(tempoBpm: number): number {
  return beatsToDurationSeconds(1, tempoBpm);
}

/** Maximum timeline-beat extent addressable within decoded source for stretch clips. */
export function alignmentMaxSourceBeatExtent(
  alignment: Pick<AudioClipAlignment, "sourceDurationSeconds" | "sourceSecondsPerBeat">,
): number {
  if (alignment.sourceSecondsPerBeat <= 0) return 0;
  return alignment.sourceDurationSeconds / alignment.sourceSecondsPerBeat;
}

export function resolveAudioClipSourceDurationBeats(
  durationSeconds: number | null | undefined,
  tempoBpm: number,
  alignment?: AudioClipAlignment,
): number | null {
  if (durationSeconds == null || !Number.isFinite(durationSeconds)) {
    return null;
  }
  if (alignment?.mode === "stretch") {
    return alignmentMaxSourceBeatExtent(alignment);
  }
  return (durationSeconds * tempoBpm) / 60;
}

export function clampPlaybackRate(rate: number): {
  rate: number;
  limited: boolean;
} {
  if (!Number.isFinite(rate) || rate <= 0) {
    return { rate: 1, limited: true };
  }
  if (rate < MIN_PLAYBACK_RATE) {
    return { rate: MIN_PLAYBACK_RATE, limited: true };
  }
  if (rate > MAX_PLAYBACK_RATE) {
    return { rate: MAX_PLAYBACK_RATE, limited: true };
  }
  return { rate, limited: false };
}

function clampStretchSourceWindow(
  sourceOffsetSeconds: number,
  sourceDurationSeconds: number,
  maxSourceSeconds: number,
): { sourceOffsetSeconds: number; sourceDurationSeconds: number } {
  const clampedOffset = Math.min(Math.max(0, sourceOffsetSeconds), maxSourceSeconds);
  const maxDuration = Math.max(0, maxSourceSeconds - clampedOffset);
  return {
    sourceOffsetSeconds: clampedOffset,
    sourceDurationSeconds: Math.min(Math.max(0, sourceDurationSeconds), maxDuration),
  };
}

export function computeAudioClipPlaybackTiming(
  input: AudioClipPlaybackTimingInput,
): AudioClipPlaybackTiming {
  const projectSpb = projectSecondsPerBeat(input.projectTempoBpm);
  const requestedOutputDurationSeconds = Math.max(
    0,
    input.playDurationBeats * projectSpb,
  );

  if (input.alignment?.mode === "stretch") {
    const sourceSpb = input.alignment.sourceSecondsPerBeat;
    const rawOffsetSeconds =
      (input.sourceOffsetBeats + input.timelineOffsetBeats) * sourceSpb;
    const rawDurationSeconds = input.playDurationBeats * sourceSpb;
    const { sourceOffsetSeconds, sourceDurationSeconds } = clampStretchSourceWindow(
      rawOffsetSeconds,
      rawDurationSeconds,
      input.reversedFromBeats === undefined
        ? input.alignment.sourceDurationSeconds
        : input.reversedFromBeats * sourceSpb,
    );
    const playbackRate = resolveAudioClipStretchRate(
      input.alignment,
      input.projectTempoBpm,
    );
    const playbackRateLimited = clampPlaybackRate(sourceSpb / projectSpb).limited;
    const maxAchievableOutputSeconds =
      playbackRate > 0 ? sourceDurationSeconds / playbackRate : 0;
    const outputDurationSeconds = Math.min(
      requestedOutputDurationSeconds,
      maxAchievableOutputSeconds,
    );

    return {
      sourceOffsetSeconds,
      sourceDurationSeconds,
      requestedOutputDurationSeconds,
      outputDurationSeconds,
      playbackRate,
      playbackRateLimited,
    };
  }

  const sourceOffsetSeconds = Math.max(
    0,
    (input.sourceOffsetBeats + input.timelineOffsetBeats) * projectSpb,
  );
  const sourceDurationSeconds = requestedOutputDurationSeconds;

  return {
    sourceOffsetSeconds,
    sourceDurationSeconds,
    requestedOutputDurationSeconds,
    outputDurationSeconds: requestedOutputDurationSeconds,
    playbackRate: 1,
    playbackRateLimited: false,
  };
}

/** A position in a clip's file, which may lie past its end. */
export function mapFileBeatsToSeconds(
  beats: number,
  tempoBpm: number,
  alignment?: AudioClipAlignment,
): number {
  return alignment?.mode === "stretch"
    ? beats * alignment.sourceSecondsPerBeat
    : beatsToDurationSeconds(beats, tempoBpm);
}

export function mapClipBeatsToSourceSeconds(
  beats: number,
  tempoBpm: number,
  alignment?: AudioClipAlignment,
): number {
  if (alignment?.mode === "stretch") {
    const maxBeats = alignmentMaxSourceBeatExtent(alignment);
    const clampedBeats = Math.min(Math.max(0, beats), maxBeats);
    return clampedBeats * alignment.sourceSecondsPerBeat;
  }
  return beatsToDurationSeconds(beats, tempoBpm);
}

export function timingParityDeltaMs(
  live: AudioClipPlaybackTiming,
  bounce: AudioClipPlaybackTiming,
): number {
  const deltas = [
    live.sourceOffsetSeconds - bounce.sourceOffsetSeconds,
    live.sourceDurationSeconds - bounce.sourceDurationSeconds,
    live.requestedOutputDurationSeconds - bounce.requestedOutputDurationSeconds,
    live.outputDurationSeconds - bounce.outputDurationSeconds,
  ];
  return Math.max(...deltas.map((delta) => Math.abs(delta * 1000)));
}

export function timingWithinLiveBounceParity(
  live: AudioClipPlaybackTiming,
  bounce: AudioClipPlaybackTiming,
): boolean {
  if (Math.abs(live.playbackRate - bounce.playbackRate) > 1e-9) return false;
  return timingParityDeltaMs(live, bounce) <= LIVE_BOUNCE_TIMING_PARITY_TOLERANCE_MS;
}

/** Short enough to keep an attack sharp, long enough to hide a cut. */
export const CUT_FADE_SECONDS = 0.003;

/**
 * Start a source whose audio was already stretched to `timing.playbackRate`.
 *
 * A clip cut from the middle of a file would click, so its edges are faded. The
 * fade-out runs past the end of the clip, over audio the next slice fades in on.
 * Slices left in place therefore add up to the uncut audio.
 */
export function startPlaybackSource(
  source: {
    fadeIn: unknown;
    fadeOut: unknown;
    start: (time?: number, offset?: number, duration?: number) => unknown;
  },
  timing: Pick<
    AudioClipPlaybackTiming,
    "playbackRate" | "sourceOffsetSeconds" | "outputDurationSeconds"
  >,
  time: number,
): void {
  source.fadeIn = timing.sourceOffsetSeconds > 0 ? CUT_FADE_SECONDS : 0;
  source.fadeOut = CUT_FADE_SECONDS;
  source.start(
    time,
    timing.sourceOffsetSeconds / timing.playbackRate,
    // Tone ends the fade-out here, so this moves its start to the end of the clip.
    timing.outputDurationSeconds + CUT_FADE_SECONDS,
  );
}
