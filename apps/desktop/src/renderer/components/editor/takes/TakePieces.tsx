import { activeTakeFit, type AudioClip } from "@composer/song";
import { beatToPx } from "@/lib/editor/zoom";
import { TakePieceWaveform } from "../ClipWaveform";
import type { TakesView } from "./takes-view";

/** The parts of takes that the song plays, in the color of their track. */
export function TakePieces({
  clip,
  pieces,
  isNumbered,
  view: { pixelsPerBeat, ...view },
}: {
  clip: AudioClip;
  pieces: readonly AudioClip[];
  isNumbered?: boolean;
  view: TakesView;
}) {
  return pieces.map((piece) => (
    <div
      key={piece.id}
      className="editor-take-piece is-used"
      style={{
        "--take-piece-left": `${beatToPx(piece.startBeat - clip.startBeat, pixelsPerBeat)}px`,
        "--take-piece-width": `${beatToPx(piece.durationBeats, pixelsPerBeat)}px`,
      }}
    >
      <TakePieceWaveform {...view} clip={clip} piece={piece} />
      {isNumbered && <span>{activeTakeFit(piece).number}</span>}
    </div>
  ));
}
