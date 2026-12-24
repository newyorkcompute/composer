import { trackCrossfades, type CrossfadeCurve } from "@composer/song/clip-crossfades";
import { beatToPx, HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR } from "@/lib/editor/zoom";
import type { AudioClip } from "@composer/song";

/** Gain drawn from the bottom (silent) to the top (full) of a 100 by 100 box. */
const CURVE_PATHS: Record<CrossfadeCurve, string> = {
  "equal-power": "M0 0 C36 0 80 48 100 100 M0 100 C20 48 64 0 100 0",
  "equal-gain": "M0 0 L100 100 M0 100 L100 0",
};

/** Marks where two clips on a track fade into each other. */
export function ClipCrossfades({
  clips,
  pixelsPerBeat,
}: {
  clips: readonly AudioClip[];
  pixelsPerBeat: number;
}) {
  const scaled = (beats: number) =>
    `calc(${beatToPx(beats, pixelsPerBeat)}px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1))`;

  return trackCrossfades(clips).map(
    ({ outgoingId, incomingId, startBeat, durationBeats, curve }) => (
      <div
        key={`${outgoingId}:${incomingId}`}
        className="editor-clip-crossfade"
        style={{
          "--crossfade-left": scaled(startBeat),
          "--crossfade-width": scaled(durationBeats),
        }}
        data-testid="clip-crossfade"
        aria-hidden
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          <path
            d={CURVE_PATHS[curve]}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </div>
    ),
  );
}
