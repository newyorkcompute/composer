export type ClipEnvelopeParams = {
  durationBeats: number;
  gain?: number;
  fadeInBeats?: number;
  fadeOutBeats?: number;
};

type NormalizedClipEnvelope = {
  durationBeats: number;
  gain: number;
  fadeIn: number;
  fadeOut: number;
};

function normalizeClipEnvelope(clip: ClipEnvelopeParams): NormalizedClipEnvelope {
  const gain = clip.gain ?? 1;
  const durationBeats = clip.durationBeats;
  const fadeIn = Math.max(0, Math.min(clip.fadeInBeats ?? 0, durationBeats));
  const fadeOut = Math.max(0, Math.min(clip.fadeOutBeats ?? 0, durationBeats - fadeIn));
  return { durationBeats, gain, fadeIn, fadeOut };
}

/**
 * Linear gain at a position within the clip (beats from clip start).
 */
export function clipEnvelopeGainAtBeat(
  clip: ClipEnvelopeParams,
  beatWithinClip: number,
): number {
  const { durationBeats, gain, fadeIn, fadeOut } = normalizeClipEnvelope(clip);

  if (beatWithinClip < 0) return 0;
  if (beatWithinClip >= durationBeats) return 0;

  const fadeOutStart = durationBeats - fadeOut;

  if (fadeOut > 0 && beatWithinClip >= fadeOutStart) {
    const progress = (beatWithinClip - fadeOutStart) / fadeOut;
    return gain * (1 - progress);
  }

  if (fadeIn > 0 && beatWithinClip < fadeIn) {
    return (beatWithinClip / fadeIn) * gain;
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

  const { fadeIn, fadeOut, durationBeats } = normalized;
  const fadeInEnd = fadeIn;
  const fadeOutStart = durationBeats - fadeOut;

  if (fadeIn > 0 && fadeInEnd > windowStart && fadeInEnd <= windowEnd) {
    addPoint(fadeInEnd);
  }

  if (
    fadeOut > 0 &&
    fadeOutStart > windowStart &&
    fadeOutStart < windowEnd &&
    clipEnvelopeGainAtBeat(envelopeClip, fadeOutStart) !== normalized.gain
  ) {
    addPoint(fadeOutStart);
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
