"use client";

import { useRef, useState, type PointerEvent } from "react";
import { takeSpans, type AudioClip, type Beat } from "@composer/song";
import { wholeTake } from "@composer/song/take-pieces";
import type { TakeLine } from "@/lib/editor/take-lines";
import { beatToPx, pxToBeat } from "@/lib/editor/zoom";
import { cn } from "@composer/ui/lib/utils";
import { ClipWaveform } from "../ClipWaveform";
import { TakePieces } from "./TakePieces";
import type { CutAt, TakesView } from "./takes-view";

/** A shaky click should pick a line, not a sliver of it. */
const DRAG_THRESHOLD_PX = 4;
const ROUNDING_BEATS = 0.01;

interface TakeLaneProps {
  clip: AudioClip;
  number: number;
  /** The parts of this take that the song plays. */
  pieces: readonly AudioClip[];
  lines: readonly TakeLine[];
  view: TakesView;
  cutAt: CutAt;
  /** The line that the Tab key goes to, if it is in this take. */
  tabLine: number | null;
  onFocusLine: (index: number) => void;
  onPick: (line: TakeLine) => void;
  onStretchPreview: (from: Beat, to: Beat) => void;
  onStretchCommit: () => void;
  onStretchCancel: () => void;
}

/** All of one take, to click the lines of it that the song should play. */
export function TakeLane({
  clip,
  number,
  pieces,
  lines,
  view,
  cutAt,
  tabLine,
  onFocusLine,
  onPick,
  onStretchPreview,
  onStretchCommit,
  onStretchCancel,
}: TakeLaneProps) {
  const { pixelsPerBeat, ...look } = view;
  const press = useRef<{ x: number; beat: Beat; isDrag: boolean } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const take = wholeTake(clip, number);
  const spans = takeSpans(clip).filter((span) => span.number === number);
  const isUsed = (line: TakeLine) =>
    spans.some(
      (span) =>
        span.startBeat <= line.startBeat + ROUNDING_BEATS &&
        span.endBeat >= line.endBeat - ROUNDING_BEATS,
    );

  const beatAt = (event: PointerEvent<HTMLElement>) =>
    pxToBeat(event.clientX - event.currentTarget.getBoundingClientRect().left, pixelsPerBeat);
  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    press.current = { x: event.clientX, beat: beatAt(event), isDrag: false };
  };
  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const from = press.current;
    if (!from || event.buttons === 0) return;
    if (!from.isDrag) {
      if (Math.abs(event.clientX - from.x) < DRAG_THRESHOLD_PX) return;
      from.isDrag = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      setIsDragging(true);
    }
    const isFree = event.metaKey || event.ctrlKey;
    const ends = [cutAt(from.beat, isFree), cutAt(beatAt(event), isFree)];
    onStretchPreview(Math.min(...ends), Math.max(...ends));
  };
  const endDrag = (finish: () => void) => () => {
    if (press.current?.isDrag) finish();
    setIsDragging(false);
  };

  return (
    <div
      className={cn("editor-take-lane", isDragging && "is-dragging")}
      role="group"
      aria-label={`Lines of take ${number}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag(onStretchCommit)}
      onPointerCancel={endDrag(onStretchCancel)}
    >
      {take && (
        <div
          className="editor-take-piece"
          style={{
            "--take-piece-left": `${beatToPx(take.startBeat - clip.startBeat, pixelsPerBeat)}px`,
            "--take-piece-width": `${beatToPx(take.durationBeats, pixelsPerBeat)}px`,
          }}
        >
          <ClipWaveform {...look} clip={take} />
        </div>
      )}
      <TakePieces clip={clip} pieces={pieces} view={view} />
      {lines.map((line, index) => (
        // eslint-disable-next-line no-restricted-syntax -- a stretch of the waveform, drawn on by dragging
        <button
          key={line.startBeat}
          type="button"
          className="editor-take-line"
          data-take={number}
          data-line={index}
          style={{
            "--take-piece-left": `${beatToPx(line.startBeat, pixelsPerBeat)}px`,
            "--take-piece-width": `${beatToPx(line.endBeat - line.startBeat, pixelsPerBeat)}px`,
          }}
          tabIndex={index === tabLine ? 0 : -1}
          aria-label={`Line ${index + 1} of take ${number}`}
          aria-pressed={isUsed(line)}
          onFocus={() => onFocusLine(index)}
          onClick={(event) => {
            // A key has no detail, and the click that ends a drag picks nothing.
            const endsDrag = event.detail > 0 && press.current?.isDrag;
            if (!endsDrag && !isUsed(line)) onPick(line);
          }}
        />
      ))}
    </div>
  );
}
