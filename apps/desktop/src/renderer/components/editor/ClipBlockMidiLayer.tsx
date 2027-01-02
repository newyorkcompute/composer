"use client";

import { memo, type PointerEvent as ReactPointerEvent } from "react";
import { midiClipNotePaths } from "@/lib/editor/clip-mini-notes";
import { isMidiClipLooping, normalizeMidiClipLoop, type MidiClip } from "@composer/song";
import { ClipBlockRightEdgeHandles } from "./ClipBlockRightEdgeHandles";
import { ClipLoopSeparators } from "./ClipLoopSeparators";

/** What `.editor-clip-notes` leaves free above and below the notes. */
const CLIP_LABEL_SPACE_PX = 21;

export type ClipBlockMidiLayerProps = {
  midiClip: MidiClip;
  durationBeats: number;
  clipWidthPx: number;
  trackRowHeight: number;
  isDragging: boolean;
  isPreview: boolean;
  isLocked: boolean;
  onClipPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
};

export const ClipBlockMidiLayer = memo(function ClipBlockMidiLayer({
  midiClip,
  durationBeats,
  clipWidthPx,
  trackRowHeight,
  isDragging,
  isPreview,
  isLocked,
  onClipPointerDown,
}: ClipBlockMidiLayerProps) {
  const notesHeightPx = trackRowHeight - CLIP_LABEL_SPACE_PX;
  const { notes, repeats } = midiClipNotePaths(midiClip, clipWidthPx, notesHeightPx);
  const loop = normalizeMidiClipLoop(midiClip);
  const loopSeparators =
    isMidiClipLooping(midiClip) && loop
      ? Array.from(
          {
            length: Math.floor(
              (midiClip.durationBeats - loop.loopOffsetBeats) / loop.loopLengthBeats,
            ),
          },
          (_, index) => loop.loopOffsetBeats + (index + 1) * loop.loopLengthBeats,
        ).filter((beat) => beat < midiClip.durationBeats)
      : [];

  return (
    <>
      {(notes || repeats) && (
        // Stretches with the clip while zooming, until the clip has its new width.
        <svg
          className="editor-clip-notes"
          viewBox={`0 0 ${clipWidthPx} ${notesHeightPx}`}
          preserveAspectRatio="none"
          aria-hidden
        >
          <path d={notes} />
          {repeats && <path className="is-repeat" d={repeats} />}
        </svg>
      )}
      <ClipLoopSeparators
        beats={loopSeparators}
        durationBeats={durationBeats}
        clipWidthPx={clipWidthPx}
      />
      {!isPreview && !isLocked && (
        <ClipBlockRightEdgeHandles
          trimAction="content-end"
          isDragging={isDragging}
          onClipPointerDown={onClipPointerDown}
        />
      )}
    </>
  );
});
