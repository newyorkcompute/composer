import { sourceDurationForAudioClip } from "./clip-loop";
import type { AudioClip, Beat, ClipTakeFit, TakePart } from "./types";

/** Shorter stretches are rounding, and nobody can hear them. */
export const MIN_TAKE_PART_BEATS = 0.001;

const FIRST_TAKE: ClipTakeFit = { number: 1, gain: 1, shiftBeats: 0 };

/** How the main take of a clip lines up with its other takes. */
export function activeTakeFit(clip: AudioClip): ClipTakeFit {
  return clip.take ?? FIRST_TAKE;
}

/** A stretch of a clip that plays one take. Beats count from the start of each round of its loop. */
export interface TakeSpan {
  number: number;
  startBeat: Beat;
  endBeat: Beat;
}

/**
 * Turns beats of a clip into beats of the first take's file, and back. A reversed clip meets the
 * end of a stretch first, so both ends swap.
 */
function acrossTheFile<T extends { startBeat: Beat; endBeat: Beat }>(
  clip: AudioClip,
  { startBeat, endBeat, ...rest }: T,
  direction: "to-file" | "to-clip",
) {
  const { shiftBeats } = activeTakeFit(clip);
  if (clip.reversedFromBeats !== undefined) {
    const from = clip.reversedFromBeats - clip.sourceOffsetBeats - shiftBeats;
    return { ...rest, startBeat: from - endBeat, endBeat: from - startBeat };
  }
  const offset = (clip.sourceOffsetBeats - shiftBeats) * (direction === "to-file" ? 1 : -1);
  return { ...rest, startBeat: startBeat + offset, endBeat: endBeat + offset };
}

/** The clip's spans as parts to keep in it, next to those outside of what it plays now. */
export function partsForSpans(clip: AudioClip, spans: readonly TakeSpan[]): TakePart[] {
  const { number: mainNumber } = activeTakeFit(clip);
  const window = acrossTheFile(
    clip,
    { startBeat: 0, endBeat: sourceDurationForAudioClip(clip) },
    "to-file",
  );
  const hidden = (clip.takeParts ?? []).flatMap((part) => [
    { ...part, endBeat: Math.min(part.endBeat, window.startBeat) },
    { ...part, startBeat: Math.max(part.startBeat, window.endBeat) },
  ]);
  const shown = spans
    .filter(({ number }) => number !== mainNumber)
    .map((span) => acrossTheFile(clip, span, "to-file") as TakePart);
  return joined([...hidden, ...shown]);
}

/** In order, without slivers, and with stretches of one take that touch as one. */
function joined<T extends TakeSpan>(spans: readonly T[]): T[] {
  return spans
    .filter(({ startBeat, endBeat }) => endBeat - startBeat >= MIN_TAKE_PART_BEATS)
    .sort((left, right) => left.startBeat - right.startBeat)
    .reduce<T[]>((result, span) => {
      const last = result.at(-1);
      const touches =
        last?.number === span.number && span.startBeat - last.endBeat < MIN_TAKE_PART_BEATS;
      return touches
        ? [...result.slice(0, -1), { ...last, endBeat: span.endBeat }]
        : [...result, span];
    }, []);
}

/** Which take plays where in the clip, from its start to its end, or in one round if it loops. */
export function takeSpans(clip: AudioClip): TakeSpan[] {
  const { number } = activeTakeFit(clip);
  const length = sourceDurationForAudioClip(clip);
  const parts = joined(
    (clip.takeParts ?? []).map((part) => {
      const { startBeat, endBeat } = acrossTheFile(clip, part, "to-clip");
      return {
        number: part.number,
        startBeat: Math.max(0, startBeat),
        endBeat: Math.min(length, endBeat),
      };
    }),
  );
  const starts = [0, ...parts.map(({ endBeat }) => endBeat)];
  const gaps = starts.map((startBeat, index) => ({
    number,
    startBeat,
    endBeat: parts[index]?.startBeat ?? length,
  }));
  // The gaps end exactly where the parts start, or slivers of silence would be left between them.
  const spans = joined([...parts, ...gaps]);
  return spans.map((span, index) => ({
    ...span,
    startBeat: index === 0 ? 0 : spans[index - 1]!.endBeat,
    endBeat: index === spans.length - 1 ? length : span.endBeat,
  }));
}

/** The takes that are heard in a clip, oldest first. */
export function heardTakeNumbers(clip: AudioClip): number[] {
  if (!clip.takeParts) return [activeTakeFit(clip).number];
  return [...new Set(takeSpans(clip).map(({ number }) => number))].sort((a, b) => a - b);
}

/** Whether a clip plays parts of several takes, which no single file holds. */
export function combinesTakes(clip: AudioClip): boolean {
  return heardTakeNumbers(clip).length > 1;
}
