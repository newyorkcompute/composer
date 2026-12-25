import { sourceDurationForAudioClip, type AudioClip, type Beat } from "@composer/song";
import type { AudioClipAlignment } from "@composer/song/audio-clip-alignment";
import {
  alignmentMaxSourceBeatExtent,
  resolveAudioClipSourceDurationBeats,
} from "@composer/desktop/shared/audio-clip-playback-timing";
import { clipFadeOutPlacement, fadesAfterTrim } from "@composer/song/clip-envelope";
import { snapClipBeat } from "@composer/song/clip-edit";

export const DEFAULT_AUDIO_GAIN = 1;
export const MIN_AUDIO_GAIN = 0;
export const MAX_AUDIO_GAIN = 2;
export const MIN_CLIP_DURATION_BEATS = 0.001;

const EPSILON = 1e-6;

function clampRange(value: Beat, min: Beat, max: Beat): Beat {
  return Math.min(max, Math.max(min, value));
}

function snapIfProvided(beat: Beat, snap: Beat | null | undefined): Beat {
  if (snap === undefined || snap === null) return beat;
  return snapClipBeat(beat, snap);
}

function sourceOffsetBeats(clip: AudioClip): Beat {
  return clip.sourceOffsetBeats ?? 0;
}

function audioClipUnchanged(clip: AudioClip, next: AudioClip): boolean {
  return (
    next.startBeat === clip.startBeat &&
    next.durationBeats === clip.durationBeats &&
    (next.loopLengthBeats ?? null) === (clip.loopLengthBeats ?? null) &&
    (next.sourceOffsetBeats ?? 0) === (clip.sourceOffsetBeats ?? 0) &&
    (next.fadeInBeats ?? 0) === (clip.fadeInBeats ?? 0) &&
    (next.fadeOutBeats ?? 0) === (clip.fadeOutBeats ?? 0) &&
    (next.fadeInOffsetBeats ?? 0) === (clip.fadeInOffsetBeats ?? 0) &&
    (next.fadeOutOffsetBeats ?? 0) === (clip.fadeOutOffsetBeats ?? 0) &&
    (next.fadeOutAnchorBeats ?? 0) === (clip.fadeOutAnchorBeats ?? 0) &&
    (next.gain ?? DEFAULT_AUDIO_GAIN) === (clip.gain ?? DEFAULT_AUDIO_GAIN) &&
    next.alignment === clip.alignment
  );
}

function withSourceOffset(clip: AudioClip, offset: Beat): AudioClip {
  if (offset === 0 && clip.sourceOffsetBeats === undefined) {
    return clip;
  }
  return { ...clip, sourceOffsetBeats: offset };
}

export function clampAudioClipFades(clip: AudioClip): AudioClip {
  const fadeIn = Math.max(0, Math.min(clip.fadeInBeats ?? 0, clip.durationBeats));
  const fadeInOffset = Math.max(0, Math.min(clip.fadeInOffsetBeats ?? 0, fadeIn));
  const fadeOut = Math.max(
    0,
    Math.min(clip.fadeOutBeats ?? 0, clip.durationBeats - fadeIn),
  );
  const fadeOutOffset = Math.max(0, Math.min(clip.fadeOutOffsetBeats ?? 0, fadeOut));

  if (
    fadeIn === (clip.fadeInBeats ?? 0) &&
    fadeOut === (clip.fadeOutBeats ?? 0) &&
    fadeInOffset === (clip.fadeInOffsetBeats ?? 0) &&
    fadeOutOffset === (clip.fadeOutOffsetBeats ?? 0)
  ) {
    return clip;
  }

  return {
    ...clip,
    fadeInBeats: fadeIn,
    fadeOutBeats: fadeOut,
    fadeInOffsetBeats: fadeInOffset,
    fadeOutOffsetBeats: fadeOutOffset,
  };
}

/** Source extent of the clip window within the file, in beats */
export function audioClipSourceStartBeats(clip: AudioClip): Beat {
  return sourceOffsetBeats(clip);
}

export function audioClipSourceEndBeats(clip: AudioClip): Beat {
  return sourceOffsetBeats(clip) + clip.durationBeats;
}

/** How far right a clip can reach into its audio, or null while that is unknown. */
export function resolvedSourceDurationBeats(
  sourceDurationBeats: Beat | null | undefined,
  clip: AudioClip,
): Beat | null {
  if (clip.reversedFromBeats !== undefined) {
    return clip.reversedFromBeats;
  }
  if (sourceDurationBeats != null) {
    return sourceDurationBeats;
  }
  if (clip.alignment?.mode === "stretch") {
    return alignmentMaxSourceBeatExtent(clip.alignment);
  }
  return null;
}

/** Convert source file duration (seconds) to beats at project tempo or stretch mapping. */
export function sourceDurationSecondsToBeats(
  durationSeconds: number,
  tempoBpm: number,
  alignment?: AudioClipAlignment,
): Beat {
  if (alignment?.mode === "stretch") {
    return durationSeconds / alignment.sourceSecondsPerBeat;
  }
  return (durationSeconds * tempoBpm) / 60;
}

/**
 * Maximum source end beat available for this asset (full file length in beats).
 * If durationSeconds is null/unknown, return null (caller disables outward trim).
 */
export function audioSourceDurationBeats(
  durationSeconds: number | null | undefined,
  tempoBpm: number,
  alignment?: AudioClipAlignment,
): Beat | null {
  return resolveAudioClipSourceDurationBeats(durationSeconds, tempoBpm, alignment);
}

export function trimAudioClipStart(
  clip: AudioClip,
  rawNewStartBeat: Beat,
  options: {
    maxBeat: Beat;
    snap?: Beat | null;
    sourceDurationBeats?: Beat | null;
  },
): AudioClip {
  const rightEdge = clip.startBeat + clip.durationBeats;
  const sourceOffset = sourceOffsetBeats(clip);
  const maxSourceBeats = resolvedSourceDurationBeats(options.sourceDurationBeats, clip);

  let newStart = snapIfProvided(rawNewStartBeat, options.snap);
  newStart = clampRange(newStart, 0, rightEdge - MIN_CLIP_DURATION_BEATS);

  if (maxSourceBeats == null) {
    newStart = Math.max(newStart, clip.startBeat);
  } else {
    newStart = Math.max(newStart, clip.startBeat - sourceOffset);
    const activeCycleDuration = clip.loopLengthBeats ?? clip.durationBeats;
    const sourceEnd = sourceOffset + activeCycleDuration;
    if (sourceEnd > maxSourceBeats + EPSILON) {
      const maxStart = clip.startBeat + activeCycleDuration - (sourceEnd - maxSourceBeats);
      newStart = Math.max(newStart, maxStart);
    }
  }

  // Past its first round, a loop can only start where one of its rounds does.
  const { loopLengthBeats } = clip;
  const roundsCut = loopLengthBeats
    ? Math.floor((newStart - clip.startBeat + EPSILON) / loopLengthBeats)
    : 0;
  if (loopLengthBeats && roundsCut > 0) newStart = clip.startBeat + roundsCut * loopLengthBeats;

  const deltaStart = newStart - clip.startBeat;
  if (Math.abs(deltaStart) < EPSILON) return clip;

  const newSourceOffset = roundsCut > 0 ? sourceOffset : sourceOffset + deltaStart;
  const newDuration = rightEdge - newStart;
  let nextLoopLength = loopLengthBeats;
  if (nextLoopLength != null) {
    const adjusted = roundsCut > 0 ? nextLoopLength : nextLoopLength - deltaStart;
    nextLoopLength =
      adjusted >= MIN_CLIP_DURATION_BEATS && adjusted < newDuration - EPSILON
        ? adjusted
        : undefined;
  }

  const next = withSourceOffset(
    {
      ...clip,
      ...fadesAfterTrim(clip, { startDelta: deltaStart, durationBeats: newDuration }),
      startBeat: newStart,
      durationBeats: newDuration,
      loopLengthBeats: nextLoopLength,
    },
    newSourceOffset,
  );
  return audioClipUnchanged(clip, next) ? clip : next;
}

export function trimAudioClipEnd(
  clip: AudioClip,
  rawNewEndBeat: Beat,
  options: {
    maxBeat: Beat;
    snap?: Beat | null;
    sourceDurationBeats?: Beat | null;
  },
): AudioClip {
  const sourceOffset = sourceOffsetBeats(clip);
  const maxSourceBeats = resolvedSourceDurationBeats(options.sourceDurationBeats, clip);

  let newEnd = snapIfProvided(rawNewEndBeat, options.snap);
  newEnd = clampRange(
    newEnd,
    clip.startBeat + MIN_CLIP_DURATION_BEATS,
    options.maxBeat,
  );

  let newDuration = newEnd - clip.startBeat;
  if (maxSourceBeats != null) {
    newDuration = Math.min(
      newDuration,
      Math.max(0, maxSourceBeats - sourceOffset),
    );
  } else {
    // Without decoded source length, only allow inward trim relative to the known cycle.
    newDuration = Math.min(newDuration, clip.loopLengthBeats ?? clip.durationBeats);
  }
  newDuration = clampRange(
    newDuration,
    MIN_CLIP_DURATION_BEATS,
    options.maxBeat - clip.startBeat,
  );

  if (
    Math.abs(newDuration - clip.durationBeats) < EPSILON &&
    clip.loopLengthBeats == null
  ) {
    return clip;
  }

  const next = {
    ...clip,
    ...fadesAfterTrim(clip, { startDelta: 0, durationBeats: newDuration }),
    durationBeats: newDuration,
    loopLengthBeats: undefined,
  };
  return audioClipUnchanged(clip, next) ? clip : next;
}

export function resizeAudioClipLoop(
  clip: AudioClip,
  rawDurationBeats: Beat,
  options: {
    maxBeat: Beat;
    snap?: Beat | null;
  },
): AudioClip {
  const sourceCycle = Math.max(MIN_CLIP_DURATION_BEATS, sourceDurationForAudioClip(clip));
  const maxDuration = Math.max(sourceCycle, options.maxBeat - clip.startBeat);
  const snappedDuration = snapIfProvided(rawDurationBeats, options.snap);
  const durationBeats = clampRange(snappedDuration, sourceCycle, maxDuration);
  const nextLoopLength =
    durationBeats > sourceCycle + EPSILON ? sourceCycle : undefined;

  const next = {
    ...clip,
    ...fadesAfterTrim(clip, { startDelta: 0, durationBeats }),
    durationBeats,
    loopLengthBeats: nextLoopLength,
  };
  return audioClipUnchanged(clip, next) ? clip : next;
}

export function setAudioClipFadeIn(clip: AudioClip, fadeInBeats: Beat): AudioClip {
  const clampedFadeIn = clampRange(fadeInBeats, 0, clipFadeOutPlacement(clip).startBeat);
  if (Math.abs(clampedFadeIn - (clip.fadeInBeats ?? 0)) < EPSILON) {
    return clip;
  }
  return { ...clip, fadeInBeats: clampedFadeIn, fadeInOffsetBeats: 0 };
}

export function setAudioClipFadeOut(clip: AudioClip, fadeOutBeats: Beat): AudioClip {
  const fadeIn = clip.fadeInBeats ?? 0;
  const clampedFadeOut = clampRange(
    fadeOutBeats,
    0,
    Math.max(0, clip.durationBeats - fadeIn),
  );
  if (Math.abs(clampedFadeOut - (clip.fadeOutBeats ?? 0)) < EPSILON) {
    return clip;
  }
  return {
    ...clip,
    fadeOutBeats: clampedFadeOut,
    fadeOutOffsetBeats: 0,
    fadeOutAnchorBeats: 0,
  };
}

export function setAudioClipGain(clip: AudioClip, gain: number): AudioClip {
  const clampedGain = clampRange(gain, MIN_AUDIO_GAIN, MAX_AUDIO_GAIN);
  const currentGain = clip.gain ?? DEFAULT_AUDIO_GAIN;
  if (Math.abs(clampedGain - currentGain) < EPSILON) {
    return clip;
  }
  return { ...clip, gain: clampedGain };
}

export function gainToDb(gain: number): number {
  if (gain <= 0) return Number.NEGATIVE_INFINITY;
  return 20 * Math.log10(gain);
}

export function dbToGain(db: number): number {
  if (!Number.isFinite(db) || db === Number.NEGATIVE_INFINITY) {
    return 0;
  }
  return 10 ** (db / 20);
}
