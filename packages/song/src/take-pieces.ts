import { withCrossfades, type CrossfadedAudioClip, type CrossfadeRamp } from "./clip-crossfades";
import { envelopeFades } from "./clip-edit";
import { splitClipEnvelopeAtBeat, type SplitClipEnvelope } from "./clip-envelope";
import { expandedAudioClipIterations, sourceDurationForAudioClip } from "./clip-loop";
import { clipTakes } from "./clip-takes";
import { activeTakeFit, MIN_TAKE_PART_BEATS, takeSpans, type TakeSpan } from "./take-parts";
import type { AudioClip, Beat, ClipId, ClipTake } from "./types";

/** A clip as it is played. One that combines takes is played as a piece for each of its parts. */
export type PlayedAudioClip = CrossfadedAudioClip & {
  /** The clip of the song that this is a piece of. */
  wholeClipId?: ClipId;
};

/** The clips of an audio track as they should sound, with crossfades and the chosen takes. */
export function playedClips(clips: readonly AudioClip[]): PlayedAudioClip[] {
  return withCrossfades(clips).flatMap((clip) => (clip.takeParts ? takePieces(clip) : [clip]));
}

/**
 * Plain clips of one take each. They only touch: the engines hide such a cut with a fade of a
 * few milliseconds, as they do after a split.
 */
export function takePieces(clip: CrossfadedAudioClip): PlayedAudioClip[] {
  const takes = new Map(clipTakes(clip).map((take) => [take.number, take]));
  const spans = takeSpans(clip);
  return expandedAudioClipIterations(clip).flatMap(({ clipOffsetBeats, durationBeats }) =>
    spans.flatMap(({ number, startBeat, endBeat }) => {
      const take = takes.get(number);
      const span = { number, startBeat, endBeat: Math.min(endBeat, durationBeats) };
      return (take && takePiece(clip, take, span, clipOffsetBeats)) ?? [];
    }),
  );
}

/** Null where the take has no sound. */
function takePiece(
  clip: CrossfadedAudioClip,
  take: ClipTake,
  span: TakeSpan,
  roundStartBeat: Beat,
): PlayedAudioClip | null {
  const { takeParts: _parts, otherTakes: _others, take: _main, ...rest } = clip;
  const { assetPath, alignment, timing, generationMetadata, number, gain, shiftBeats } = take;
  const shift = shiftBeats - activeTakeFit(clip).shiftBeats;
  const reversedFromBeats =
    clip.reversedFromBeats === undefined ? undefined : clip.reversedFromBeats + shift;
  const offset = clip.sourceOffsetBeats + (reversedFromBeats === undefined ? shift : 0);
  // The take may have started recording later than the clip starts.
  const start = Math.max(span.startBeat, -offset);
  const end =
    reversedFromBeats === undefined
      ? span.endBeat
      : Math.min(span.endBeat, reversedFromBeats - offset);
  if (end - start < MIN_TAKE_PART_BEATS) return null;

  const [from, to] = [roundStartBeat + start, roundStartBeat + end];
  return {
    ...rest,
    // Named after its place, so that it plays on when another part of the clip changes.
    id: `${clip.id}:${from.toFixed(3)}:${number}`,
    wholeClipId: clip.id,
    assetPath,
    alignment,
    timing,
    generationMetadata,
    take: { number, gain, shiftBeats },
    startBeat: clip.startBeat + from,
    durationBeats: to - from,
    loopLengthBeats: undefined,
    sourceOffsetBeats: offset + start,
    reversedFromBeats,
    ...envelopeFades(envelopeBetween(clip, from, to)),
    crossfadeIn: rampBeyond(clip.crossfadeIn, from),
    crossfadeOut: rampBeyond(clip.crossfadeOut, clip.durationBeats - to),
  };
}

function envelopeBetween(clip: SplitClipEnvelope, from: Beat, to: Beat): SplitClipEnvelope {
  const fromStart = splitClipEnvelopeAtBeat(clip, from)?.right ?? clip;
  return splitClipEnvelopeAtBeat(fromStart, to - from)?.left ?? fromStart;
}

/** What is left of a crossfade after its first `outside` beats, counted from the clip's edge. */
function rampBeyond(ramp: CrossfadeRamp | undefined, outside: Beat): CrossfadeRamp | undefined {
  if (!ramp || ramp.beats <= outside) return undefined;
  return outside > 0 ? { ...ramp, beyondBeats: outside } : ramp;
}

/** All of one take as a clip of its own, for one round if the clip loops. Null if it is silent. */
export function wholeTake(clip: AudioClip, number: number): PlayedAudioClip | null {
  const take = clipTakes(clip).find((candidate) => candidate.number === number);
  const endBeat = sourceDurationForAudioClip(clip);
  return take ? takePiece(clip, take, { number, startBeat: 0, endBeat }, 0) : null;
}
