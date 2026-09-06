"use client";

import type { PointerEvent as ReactPointerEvent } from "react";
import { getMidiClipMiniNoteRects } from "@/lib/editor/clip-edit";
import { isMidiClipLooping, normalizeMidiClipLoop, type MidiClip } from "@/lib/project";

export type ClipBlockMidiLayerProps = {
  midiClip: MidiClip;
  durationBeats: number;
  trackRowHeight: number;
  isPreview: boolean;
  isLocked: boolean;
  onClipPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
};

export function ClipBlockMidiLayer({
  midiClip,
  durationBeats,
  trackRowHeight,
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
                left: `${rect.leftPercent}%`,
                width: `${rect.widthPercent}%`,
                top: `${rect.topPercent}%`,
                height: `${rect.heightPercent}%`,
                minWidth: 3,
                minHeight: 2,
              }}
            />
          ))}
        </div>
      )}
      {loopSeparators.map((beat) => (
        <span
          key={beat}
          className="editor-clip-loop-separator"
          style={{ left: `${(beat / durationBeats) * 100}%` }}
          aria-hidden
        />
      ))}
      {!isPreview && !isLocked && (
        <>
          <span
            className="editor-clip-edge-handle editor-clip-edge-handle--content"
            style={{ minHeight: Math.max(10, (trackRowHeight - 12) / 2) }}
            data-clip-action="content-end"
            onPointerDown={onClipPointerDown}
            title="Cut / expand"
            aria-label="Cut or expand clip"
          />
          <span
            className="editor-clip-edge-handle editor-clip-edge-handle--loop"
            style={{ minHeight: Math.max(10, (trackRowHeight - 12) / 2) }}
            data-clip-action="loop-end"
            onPointerDown={onClipPointerDown}
            title="Repeat / loop"
            aria-label="Repeat or loop clip"
          />
        </>
      )}
    </>
  );
}
