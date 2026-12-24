"use client";

import type { PointerEvent as ReactPointerEvent } from "react";
import { getMidiClipMiniNoteRects } from "@/lib/editor/clip-mini-notes";
import { isMidiClipLooping, normalizeMidiClipLoop, type MidiClip } from "@composer/song";
import { ClipBlockRightEdgeHandles } from "./ClipBlockRightEdgeHandles";

export type ClipBlockMidiLayerProps = {
  midiClip: MidiClip;
  durationBeats: number;
  isDragging: boolean;
  isPreview: boolean;
  isLocked: boolean;
  onClipPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
};

export function ClipBlockMidiLayer({
  midiClip,
  durationBeats,
  isDragging,
  isPreview,
  isLocked,
  onClipPointerDown,
}: ClipBlockMidiLayerProps) {
  const noteRects = getMidiClipMiniNoteRects(midiClip);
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
      {noteRects.length > 0 && (
        <div className="editor-clip-notes" aria-hidden>
          {noteRects.map((rect) => (
            <span
              key={rect.id}
              className={`editor-clip-note${rect.isRepeat ? " is-repeat" : ""}`}
              style={{
                "--clip-note-left": `${rect.leftPercent}%`,
                "--clip-note-width": `${rect.widthPercent}%`,
                "--clip-note-top": `${rect.topPercent}%`,
                "--clip-note-height": `${rect.heightPercent}%`,
              }}
            />
          ))}
        </div>
      )}
      {loopSeparators.map((beat) => (
        <span
          key={beat}
          className="editor-clip-loop-separator"
          style={{ "--loop-separator-left": `${(beat / durationBeats) * 100}%` }}
          aria-hidden
        />
      ))}
      {!isPreview && !isLocked && (
        <ClipBlockRightEdgeHandles
          trimAction="content-end"
          isDragging={isDragging}
          onClipPointerDown={onClipPointerDown}
        />
      )}
    </>
  );
}
