import type { Beat } from "@composer/song";

/** Closer together than this, the lines hide the clip instead of marking its rounds. */
const MIN_SPACING_PX = 4;

/** Marks where each round of a looped clip starts. */
export function ClipLoopSeparators({
  beats,
  durationBeats,
  clipWidthPx,
}: {
  beats: Beat[];
  durationBeats: Beat;
  clipWidthPx: number;
}) {
  if (beats.length * MIN_SPACING_PX > clipWidthPx) return null;
  return beats.map((beat) => (
    <span
      key={beat}
      className="editor-clip-loop-separator"
      style={{ "--loop-separator-left": `${(beat / durationBeats) * 100}%` }}
      aria-hidden="true"
    />
  ));
}
