import type { AudioClipAlignment } from "@composer/song/audio-clip-alignment";
import {
  beatsToDurationSeconds,
  SUPPORTED_STRETCH_PLAYBACK_RATE_MAX,
  SUPPORTED_STRETCH_PLAYBACK_RATE_MIN,
} from "@composer/song/audio-clip-alignment";

/** Live schedule and offline bounce must agree within this window. */
export const LIVE_BOUNCE_TIMING_PARITY_TOLERANCE_MS = 0.5;

export {
  SUPPORTED_STRETCH_PLAYBACK_RATE_MAX,
  SUPPORTED_STRETCH_PLAYBACK_RATE_MIN,
  isStretchPlaybackRateSupported,
  isStretchSupportedAtTempo,
  stretchPlaybackRateAtTempo,
} from "@composer/song/audio-clip-alignment";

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
  isReversed: boolean;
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
  const isReversed = input.reversedFromBeats !== undefined;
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
      isReversed,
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
    isReversed,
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
 * Start a source whose audio was already stretched to `timing.playbackRate`, and
 * return when it is first heard.
 *
 * A clip cut from the middle of its audio would click, so slices that touch
 * crossfade into the uncut audio. Cuts sit on attacks, so the crossfade happens
 * just before them, or after them when the attack plays backwards. Otherwise a
 * slice that was moved would let a moment of the neighbouring hit through.
 *
 * Starting between two samples would play a blend of them, dulling the sound, so
 * everything lands on whole samples.
 */
export function startPlaybackSource(
  source: {
    context: { sampleRate: number };
    buffer: { duration: number };
    fadeIn: unknown;
    fadeOut: unknown;
    start: (time?: number, offset?: number, duration?: number) => unknown;
  },
  timing: Pick<
    AudioClipPlaybackTiming,
    "playbackRate" | "sourceOffsetSeconds" | "outputDurationSeconds" | "isReversed"
  >,
  time: number,
): number {
  const { sampleRate } = source.context;
  const toWholeSample = (seconds: number) =>
    Math.round(seconds * sampleRate) / sampleRate;
  const fade = toWholeSample(CUT_FADE_SECONDS);
  const clipStart = toWholeSample(time);
  const clipEnd = toWholeSample(time + timing.outputDurationSeconds);
  const clipOffset = toWholeSample(timing.sourceOffsetSeconds / timing.playbackRate);
  const endsInCut =
    clipOffset + clipEnd - clipStart < source.buffer.duration - 2 / sampleRate;

  const fadeIn = Math.min(fade, clipOffset);
  const fadeOut = endsInCut ? fade : 0;
  // Nothing can be heard before the start of an export.
  const startTime = timing.isReversed ? clipStart : Math.max(0, clipStart - fadeIn);
  const endTime = timing.isReversed ? clipEnd + fadeOut : clipEnd;

  source.fadeIn = fadeIn;
  source.fadeOut = fadeOut;
  source.start(startTime, clipOffset - (clipStart - startTime), endTime - startTime);
  return startTime;
}
