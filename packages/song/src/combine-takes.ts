import { clipTakes, selectClipTake } from "./clip-takes";
import { MAX_TAKE_PARTS } from "./clip-take-assets";
import { MIN_TAKE_PART_BEATS, partsForSpans, takeSpans, type TakeSpan } from "./take-parts";
import type { AudioClip, Beat } from "./types";

/**
 * Plays one take between two beats of the clip, and leaves the rest of it as it is. Beats count
 * from the start of the clip. In a loop, every round changes.
 */
export function playTakeBetween(
  clip: AudioClip,
  { number, startBeat, endBeat }: TakeSpan,
): AudioClip {
  const spans = takeSpans(clip);
  const length = spans.at(-1)!.endBeat;
  const start = Math.max(0, startBeat);
  const end = Math.min(length, endBeat);
  const exists = clipTakes(clip).some((take) => take.number === number);
  if (!exists || end - start < MIN_TAKE_PART_BEATS) return clip;

  const around = spans.flatMap((span) => [
    { ...span, endBeat: Math.min(span.endBeat, start) },
    { ...span, startBeat: Math.max(span.startBeat, end) },
  ]);
  const others = around.filter((span) => span.endBeat - span.startBeat >= MIN_TAKE_PART_BEATS);
  // Choices in what is trimmed away stay, for when the clip gets longer again.
  const hasHiddenParts = partsForSpans(clip, []).length > 0;
  if (!hasHiddenParts && others.every((span) => span.number === number)) {
    return selectClipTake(clip, number);
  }

  const takeParts = partsForSpans(clip, [...others, { number, startBeat: start, endBeat: end }]);
  if (takeParts.length > MAX_TAKE_PARTS) return clip;
  return { ...clip, takeParts: takeParts.length > 0 ? takeParts : undefined };
}

/** Moves the place where span `index` takes over from the one before, within those two. */
export function moveTakeChange(
  clip: AudioClip,
  index: number,
  beat: Beat,
  minSpanBeats: Beat = MIN_TAKE_PART_BEATS,
): AudioClip {
  const spans = takeSpans(clip);
  const [before, after] = [spans[index - 1], spans[index]];
  if (!before || !after) return clip;
  // A span that is shorter than that already can only grow.
  const earliest = Math.min(before.startBeat + minSpanBeats, after.startBeat);
  const latest = Math.max(after.endBeat - minSpanBeats, after.startBeat);
  const to = Math.min(Math.max(beat, earliest), latest);
  return to < after.startBeat
    ? playTakeBetween(clip, { number: after.number, startBeat: to, endBeat: after.startBeat })
    : playTakeBetween(clip, { number: before.number, startBeat: after.startBeat, endBeat: to });
}
