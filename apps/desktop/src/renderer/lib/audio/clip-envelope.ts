export type ClipEnvelopeParams = {
  durationBeats: number;
  gain?: number;
  /** Matches the loudness of a clip's takes. */
  take?: { gain: number };
  fadeInBeats?: number;
  fadeOutBeats?: number;
  fadeInOffsetBeats?: number;
  fadeOutOffsetBeats?: number;
  fadeOutAnchorBeats?: number;
};

type NormalizedClipEnvelope = {
  durationBeats: number;
  gain: number;
  fadeIn: number;
  fadeOut: number;
  fadeInOffset: number;
  fadeOutOffset: number;
  fadeOutAnchor: number;
};

function resolveFadeOutAnchor(
  durationBeats: number,
  fadeOut: number,
  fadeOutOffset: number,
  fadeOutAnchorBeats: number | undefined,
): number {
  if (fadeOut <= 0) return durationBeats;
  if (fadeOutAnchorBeats != null && fadeOutAnchorBeats > 0) {
    return Math.max(0, Math.min(fadeOutAnchorBeats, durationBeats));
  }
  // A split made within a fade-out starts its child in the middle of the ramp.
  // Offset distinguishes that explicit local beat-zero anchor from legacy/default
  // anchor 0, which continues to mean "derive the anchor from clip duration".
  if (fadeOutOffset > 0) return 0;
  return Math.max(0, durationBeats - Math.min(fadeOut, durationBeats));
}

function normalizeClipEnvelope(clip: ClipEnvelopeParams): NormalizedClipEnvelope {
  const gain = (clip.gain ?? 1) * (clip.take?.gain ?? 1);
  const durationBeats = clip.durationBeats;
  // Fade durations are the remaining ramp length from this clip's start. They
  // may exceed the visible child duration after a split.
  const fadeIn = Math.max(0, clip.fadeInBeats ?? 0);
  const fadeOut = Math.max(0, clip.fadeOutBeats ?? 0);
  const fadeInOffset = Math.max(0, clip.fadeInOffsetBeats ?? 0);
  const fadeOutOffset = Math.max(0, clip.fadeOutOffsetBeats ?? 0);
  const fadeOutAnchor = resolveFadeOutAnchor(
    durationBeats,
    fadeOut,
    fadeOutOffset,
    clip.fadeOutAnchorBeats,
  );
  return { durationBeats, gain, fadeIn, fadeOut, fadeInOffset, fadeOutOffset, fadeOutAnchor };
}

/**
 * Linear gain at a position within the clip (beats from clip start).
 */
export function clipEnvelopeGainAtBeat(
  clip: ClipEnvelopeParams,
  beatWithinClip: number,
): number {
  const { durationBeats, gain, fadeIn, fadeOut, fadeInOffset, fadeOutOffset, fadeOutAnchor } =
    normalizeClipEnvelope(clip);

  if (beatWithinClip < 0) return 0;
  if (beatWithinClip >= durationBeats) return 0;

  const fadeOutRampTotal = fadeOutOffset + fadeOut;

  if (fadeOut > 0 && fadeOutRampTotal > 0 && beatWithinClip >= fadeOutAnchor) {
    const progress = (beatWithinClip - fadeOutAnchor + fadeOutOffset) / fadeOutRampTotal;
    return gain * (1 - Math.min(1, progress));
  }

  const fadeInRampTotal = fadeInOffset + fadeIn;
  if (fadeIn > 0 && fadeInRampTotal > 0 && beatWithinClip < fadeIn) {
    return ((beatWithinClip + fadeInOffset) / fadeInRampTotal) * gain;
  }

  return gain;
}

export type EnvelopeAutomationPoint = {
  /** Seconds relative to the moment player.start is called (event start) */
  timeSeconds: number;
  gain: number;
};

/**
 * Build automation points for a scheduled playback window.
 */
export function buildClipEnvelopeAutomation(
  clip: ClipEnvelopeParams,
  timelineOffsetBeats: number,
  playDurationBeats: number,
  secondsPerBeat: number,
): { initialGain: number; points: EnvelopeAutomationPoint[] } {
  const normalized = normalizeClipEnvelope(clip);
  const envelopeClip: ClipEnvelopeParams = {
    durationBeats: normalized.durationBeats,
    gain: normalized.gain,
    fadeInBeats: normalized.fadeIn,
    fadeOutBeats: normalized.fadeOut,
    fadeInOffsetBeats: normalized.fadeInOffset,
    fadeOutOffsetBeats: normalized.fadeOutOffset,
    fadeOutAnchorBeats: normalized.fadeOutAnchor,
  };

  const windowStart = timelineOffsetBeats;
  const windowEnd = timelineOffsetBeats + playDurationBeats;
  const initialGain = clipEnvelopeGainAtBeat(envelopeClip, windowStart);

  const points: EnvelopeAutomationPoint[] = [];
  const beatToTime = (beat: number) => (beat - windowStart) * secondsPerBeat;

  const addPoint = (beat: number) => {
    const timeSeconds = beatToTime(beat);
    if (timeSeconds <= 0) return;
    points.push({
      timeSeconds,
      gain: clipEnvelopeGainAtBeat(envelopeClip, beat),
    });
  };

  const { fadeIn, fadeOut, fadeOutAnchor, durationBeats } = normalized;
  const fadeInEnd = fadeIn;
  const fadeOutHold = fadeOutAnchor;
  const fadeOutEnd = fadeOutAnchor + fadeOut;

  const boundaryBeats = new Set<number>();
  if (fadeIn > 0) boundaryBeats.add(fadeInEnd);
  if (fadeOut > 0) {
    boundaryBeats.add(fadeOutHold);
    boundaryBeats.add(fadeOutEnd);
  }
  for (const beat of [...boundaryBeats].sort((left, right) => left - right)) {
    if (beat > windowStart && beat <= windowEnd) addPoint(beat);
  }

  const endTime = beatToTime(windowEnd);
  if (endTime > 0) {
    const endGain =
      fadeOut > 0 && windowEnd >= durationBeats
        ? 0
        : clipEnvelopeGainAtBeat(
            envelopeClip,
            Math.min(windowEnd, durationBeats - 1e-9),
          );
    const lastGain =
      points.length > 0 ? points[points.length - 1]!.gain : initialGain;
    if (endGain !== lastGain) {
      points.push({ timeSeconds: endTime, gain: endGain });
    }
  }

  return { initialGain, points };
}

export type SplitClipEnvelope = ClipEnvelopeParams & {
  fadeInOffsetBeats: number;
  fadeOutOffsetBeats: number;
  fadeOutAnchorBeats: number;
};

export type SplitClipEnvelopeResult = {
  left: SplitClipEnvelope;
  right: SplitClipEnvelope;
};

/**
 * Split a clip's fade envelope so audible gain is continuous across both children.
 */
export function splitClipEnvelopeAtBeat(
  clip: ClipEnvelopeParams,
  splitOffsetBeats: number,
): SplitClipEnvelopeResult | null {
  const normalized = normalizeClipEnvelope(clip);
  const { durationBeats, fadeIn, fadeOut, fadeInOffset, fadeOutOffset } =
    normalized;
  // Both children keep the take, so its gain must not be counted twice.
  const gain = clip.gain ?? 1;
  const fadeOutAnchor = resolveFadeOutAnchor(
    durationBeats,
    fadeOut,
    fadeOutOffset,
    clip.fadeOutAnchorBeats,
  );

  if (splitOffsetBeats <= 0 || splitOffsetBeats >= durationBeats) {
    return null;
  }

  const leftDuration = splitOffsetBeats;
  const rightDuration = durationBeats - splitOffsetBeats;

  let leftFadeIn = 0;
  let leftFadeInOffset = 0;
  let rightFadeIn = 0;
  let rightFadeInOffset = 0;
  if (fadeIn > 0) {
    const rampTotal = fadeInOffset + fadeIn;
    const consumedAtSplit = Math.min(rampTotal, fadeInOffset + splitOffsetBeats);

    leftFadeIn = fadeIn;
    leftFadeInOffset = fadeInOffset;

    if (consumedAtSplit < rampTotal) {
      rightFadeIn = rampTotal - consumedAtSplit;
      rightFadeInOffset = consumedAtSplit;
    }
  }

  let leftFadeOut = 0;
  let leftFadeOutOffset = fadeOutOffset;
  let leftFadeOutAnchor = 0;
  let rightFadeOut = 0;
  let rightFadeOutOffset = fadeOutOffset;
  let rightFadeOutAnchor = 0;

  if (fadeOut > 0) {
    const rampTotal = fadeOut + fadeOutOffset;
    const consumedAtSplit = Math.min(
      rampTotal,
      Math.max(0, splitOffsetBeats - fadeOutAnchor + fadeOutOffset),
    );

    if (fadeOutAnchor < leftDuration) {
      leftFadeOut = fadeOut;
      leftFadeOutOffset = fadeOutOffset;
      leftFadeOutAnchor = fadeOutAnchor;
    }

    rightFadeOut = rampTotal - consumedAtSplit;
    rightFadeOutOffset = consumedAtSplit;
    rightFadeOutAnchor = 0;
  }

  return {
    left: {
      durationBeats: leftDuration,
      gain,
      fadeInBeats: leftFadeIn,
      fadeOutBeats: leftFadeOut,
      fadeInOffsetBeats: leftFadeInOffset,
      fadeOutOffsetBeats: leftFadeOutOffset,
      fadeOutAnchorBeats: leftFadeOutAnchor,
    },
    right: {
      durationBeats: rightDuration,
      gain,
      fadeInBeats: rightFadeIn,
      fadeOutBeats: rightFadeOut,
      fadeInOffsetBeats: rightFadeInOffset,
      fadeOutOffsetBeats: rightFadeOutOffset,
      fadeOutAnchorBeats: rightFadeOutAnchor,
    },
  };
}

/** Test helper: envelope gain at seconds from the scheduled event start. */
export function envelopeGainAtEventTime(
  clip: ClipEnvelopeParams,
  timelineOffsetBeats: number,
  eventTimeSeconds: number,
  secondsPerBeat: number,
): number {
  const beatWithinClip = timelineOffsetBeats + eventTimeSeconds / secondsPerBeat;
  return clipEnvelopeGainAtBeat(clip, beatWithinClip);
}
