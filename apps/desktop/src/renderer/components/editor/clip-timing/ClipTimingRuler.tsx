import {
  barBeats,
  countedBeatLength,
  type TimeSignature,
} from "@composer/desktop/shared/time-signature";
import type { ClipTimingZoom } from "@/hooks/useClipTimingZoom";
import { formatPosition } from "@/lib/editor/clip-timeline";
import { beatToPx, pxToBeat, rulerLabelStep } from "@/lib/editor/zoom";

const MIN_LABEL_SPACING_PX = 44;

/** Names the beats of the song that a clip plays over. */
export function ClipTimingRuler({
  startBeat,
  durationBeats,
  timeSignature,
  zoom: { pixelsPerBeat, scrollLeft, viewportWidth },
}: {
  startBeat: number;
  durationBeats: number;
  timeSignature: TimeSignature;
  zoom: ClipTimingZoom;
}) {
  // Every beat, or as many whole bars as it takes for the labels to fit.
  const beatLength = countedBeatLength(timeSignature);
  const barLength = barBeats(timeSignature);
  const step =
    beatLength * pixelsPerBeat >= MIN_LABEL_SPACING_PX
      ? beatLength
      : barLength * rulerLabelStep(barLength * pixelsPerBeat, MIN_LABEL_SPACING_PX);
  const from = startBeat + pxToBeat(scrollLeft, pixelsPerBeat) - step;
  const first = Math.ceil(Math.max(startBeat, from) / step - 1e-6);
  const until = Math.min(
    startBeat + durationBeats,
    startBeat + pxToBeat(scrollLeft + viewportWidth, pixelsPerBeat),
  );
  const count = Math.max(0, Math.ceil(until / step - 1e-6) - first);
  return (
    <div className="editor-clip-timing-ruler" aria-hidden>
      {Array.from({ length: count }, (_, index) => {
        const beat = (first + index) * step;
        return (
          <div
            key={beat}
            className="editor-piano-roll-ruler-tick"
            style={{
              "--ruler-tick-left": `${beatToPx(beat - startBeat, pixelsPerBeat)}px`,
            }}
          >
            <span>{formatPosition(beat, timeSignature)}</span>
          </div>
        );
      })}
    </div>
  );
}
