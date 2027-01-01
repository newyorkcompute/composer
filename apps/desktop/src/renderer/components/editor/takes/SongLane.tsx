"use client";

import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { takeSpans, type AudioClip, type Beat } from "@composer/song";
import type { TakeSpan } from "@composer/song/take-parts";
import { beatToPx, pxToBeat } from "@/lib/editor/zoom";
import { TakePieces } from "./TakePieces";
import type { CutAt, TakesView } from "./takes-view";

interface SongLaneProps {
  clip: AudioClip;
  pieces: readonly AudioClip[];
  view: TakesView;
  cutAt: CutAt;
  stepBeats: Beat;
  /** Moves the place where part `index` starts, and shows it. */
  onMovePreview: (index: number, beat: Beat) => void;
  onMoveCommit: () => void;
  onMoveCancel: () => void;
  onMove: (index: number, beat: Beat) => void;
}

/** What the clip plays, with a handle wherever one take hands over to another. */
export function SongLane({
  clip,
  pieces,
  view,
  cutAt,
  stepBeats,
  onMovePreview,
  onMoveCommit,
  onMoveCancel,
  onMove,
}: SongLaneProps) {
  const spans = takeSpans(clip);
  return (
    <div className="editor-take-lane" role="group" aria-label="In the song">
      <TakePieces clip={clip} pieces={pieces} isNumbered view={view} />
      {spans.slice(1).map((span, index) => (
        <TakeChange
          // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- it has to stay the same handle while it is dragged
          key={index}
          before={spans[index]!}
          after={span}
          pixelsPerBeat={view.pixelsPerBeat}
          stepBeats={stepBeats}
          onDrag={(beat, isFree) => onMovePreview(index + 1, cutAt(beat, isFree))}
          onDrop={onMoveCommit}
          onCancel={onMoveCancel}
          onStep={(beat) => onMove(index + 1, beat)}
        />
      ))}
    </div>
  );
}

function TakeChange({
  before,
  after,
  pixelsPerBeat,
  stepBeats,
  onDrag,
  onDrop,
  onCancel,
  onStep,
}: {
  before: TakeSpan;
  after: TakeSpan;
  pixelsPerBeat: number;
  stepBeats: Beat;
  onDrag: (beat: Beat, isFree: boolean) => void;
  onDrop: () => void;
  onCancel: () => void;
  onStep: (beat: Beat) => void;
}) {
  const grab = useRef<{ x: number; beat: Beat } | null>(null);
  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    grab.current = { x: event.clientX, beat: after.startBeat };
  };
  const onPointerMove = (event: PointerEvent) => {
    if (!grab.current) return;
    const moved = pxToBeat(event.clientX - grab.current.x, pixelsPerBeat);
    onDrag(grab.current.beat + moved, event.metaKey || event.ctrlKey);
  };
  const end = (finish: () => void) => () => {
    if (grab.current) finish();
    grab.current = null;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!direction || event.metaKey || event.ctrlKey || event.altKey) return;
    // The same keys move whole clips elsewhere.
    event.preventDefault();
    event.stopPropagation();
    onStep(after.startBeat + direction * stepBeats);
  };
  return (
    <span
      // eslint-disable-next-line no-restricted-syntax -- dragged over the waveform
      role="slider"
      tabIndex={0}
      className="editor-take-change"
      style={{ "--take-change-left": `${beatToPx(after.startBeat, pixelsPerBeat)}px` }}
      aria-label={`Change from take ${before.number} to take ${after.number}`}
      aria-orientation="horizontal"
      aria-valuemin={before.startBeat}
      aria-valuemax={after.endBeat}
      aria-valuenow={after.startBeat}
      aria-valuetext={`${after.startBeat.toFixed(2)} beats`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end(onDrop)}
      onPointerCancel={end(onCancel)}
      onKeyDown={onKeyDown}
    />
  );
}
