import type { AudioClipAlignment } from "./audio-clip-alignment";
import {
  beatsToDurationSeconds,
  SUPPORTED_STRETCH_PLAYBACK_RATE_MAX,
  SUPPORTED_STRETCH_PLAYBACK_RATE_MIN,
} from "./audio-clip-alignment";

/** Live schedule and offline bounce must agree within this window. */
export const LIVE_BOUNCE_TIMING_PARITY_TOLERANCE_MS = 0.5;

/** Documented GrainPlayer constants shared by live playback and bounce. */
export const STRETCH_GRAIN_SIZE_SECONDS = 0.1;
export const STRETCH_GRAIN_OVERLAP_SECONDS = 0.05;
export const STRETCH_GRAIN_DETUNE_CENTS = 0;

export {
  SUPPORTED_STRETCH_PLAYBACK_RATE_MAX,
  SUPPORTED_STRETCH_PLAYBACK_RATE_MIN,
  isStretchPlaybackRateSupported,
  isStretchSupportedAtTempo,
  stretchPlaybackRateAtTempo,
} from "./audio-clip-alignment";

const MIN_PLAYBACK_RATE = SUPPORTED_STRETCH_PLAYBACK_RATE_MIN;
const MAX_PLAYBACK_RATE = SUPPORTED_STRETCH_PLAYBACK_RATE_MAX;

export interface AudioClipPlaybackTiming {
  playerKind: AudioPlaybackPlayerKind;
  sourceOffsetSeconds: number;
  sourceDurationSeconds: number;
  /** Timeline-requested wall-clock output before source/rate caps. */
  requestedOutputDurationSeconds: number;
  /** Achievable wall-clock output passed to GrainPlayer.start duration. */
  outputDurationSeconds: number;
  playbackRate: number;
  pitchPreserving: boolean;
  /** True when tempo forced the stretch rate outside supported bounds. */
  playbackRateLimited: boolean;
}

export interface AudioClipPlaybackTimingInput {
  sourceOffsetBeats: number;
  timelineOffsetBeats: number;
  playDurationBeats: number;
  projectTempoBpm: number;
  alignment?: AudioClipAlignment;
}

export type AudioPlaybackPlayerKind = "player" | "grainPlayer";

export function resolveAudioClipPlayerKind(
  alignment?: AudioClipAlignment,
): AudioPlaybackPlayerKind {
  return alignment?.mode === "stretch" ? "grainPlayer" : "player";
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
      input.alignment.sourceDurationSeconds,
    );
    const { rate: playbackRate, limited: playbackRateLimited } = clampPlaybackRate(
      sourceSpb / projectSpb,
    );
    const maxAchievableOutputSeconds =
      playbackRate > 0 ? sourceDurationSeconds / playbackRate : 0;
    const outputDurationSeconds = Math.min(
      requestedOutputDurationSeconds,
      maxAchievableOutputSeconds,
    );

    return {
      playerKind: "grainPlayer",
      sourceOffsetSeconds,
      sourceDurationSeconds,
      requestedOutputDurationSeconds,
      outputDurationSeconds,
      playbackRate,
      pitchPreserving: true,
      playbackRateLimited,
    };
  }

  const sourceOffsetSeconds = Math.max(
    0,
    (input.sourceOffsetBeats + input.timelineOffsetBeats) * projectSpb,
  );
  const sourceDurationSeconds = requestedOutputDurationSeconds;

  return {
    playerKind: "player",
    sourceOffsetSeconds,
    sourceDurationSeconds,
    requestedOutputDurationSeconds,
    outputDurationSeconds: requestedOutputDurationSeconds,
    playbackRate: 1,
    pitchPreserving: false,
    playbackRateLimited: false,
  };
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
  if (live.playerKind !== bounce.playerKind) return false;
  if (live.pitchPreserving !== bounce.pitchPreserving) return false;
  if (Math.abs(live.playbackRate - bounce.playbackRate) > 1e-9) return false;
  return timingParityDeltaMs(live, bounce) <= LIVE_BOUNCE_TIMING_PARITY_TOLERANCE_MS;
}

export function startPlaybackSource(
  source: {
    start: (time?: number, offset?: number, duration?: number) => unknown;
    playbackRate?: number;
  },
  timing: Pick<
    AudioClipPlaybackTiming,
    "playerKind" | "playbackRate" | "sourceOffsetSeconds" | "outputDurationSeconds"
  >,
  time: number,
): void {
  if (timing.playerKind === "grainPlayer") {
    source.playbackRate = timing.playbackRate;
  }
  source.start(time, timing.sourceOffsetSeconds, timing.outputDurationSeconds);
}
