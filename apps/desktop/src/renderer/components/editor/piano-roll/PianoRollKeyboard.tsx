"use client";

import { forwardRef } from "react";
import { kitDrumName } from "@/lib/audio/recorded-drums";
import type { DrumKitId } from "@composer/song/instruments";
import {
  PIANO_KEYBOARD_WIDTH,
  cNoteLabel,
  pitchToY,
} from "@/lib/editor/piano-roll";
import type { NoteName, ScaleName, TrackId } from "@composer/song";
import { useSampleDrop } from "@/hooks/useSampleDrop";
import { cn } from "@composer/ui/lib/utils";
import { pianoRollRowClassName } from "./piano-roll-ui";

export type PianoRollKeyboardProps = {
  rollHeight: number;
  rowHeight: number;
  visiblePitches: readonly number[];
  projectKey: NoteName;
  scale: ScaleName;
  /** Rows are drums, so they are named and look alike instead of like piano keys. */
  /** The kit that the keys play, if it is one. */
  drumKit?: DrumKitId | null;
  /** The user's own sounds on drum pads, by pitch. */
  sampleNames?: ReadonlyMap<number, string>;
  /** The track that takes a sound dropped on a key. */
  sampleTrackId?: TrackId | null;
  auditionEnabled?: boolean;
  pressedPitch?: number | null;
  onKeyPointerDown?: (pitch: number, event: React.PointerEvent<HTMLDivElement>) => void;
  onKeyPointerUp?: (pitch: number, event: React.PointerEvent<HTMLDivElement>) => void;
  onKeyPointerCancel?: (pitch: number) => void;
};

export const PianoRollKeyboard = forwardRef<HTMLDivElement, PianoRollKeyboardProps>(
  function PianoRollKeyboard(
    {
      rollHeight,
      rowHeight,
      visiblePitches,
      projectKey,
      scale,
      drumKit = null,
      sampleNames,
      sampleTrackId = null,
      auditionEnabled = false,
      pressedPitch = null,
      onKeyPointerDown,
      onKeyPointerUp,
      onKeyPointerCancel,
    },
    ref,
  ) {
    const { target: dropTarget, dropProps } = useSampleDrop((event) => {
      const key = (event.target as Element).closest<HTMLElement>("[data-pitch]");
      return key && sampleTrackId
        ? { trackId: sampleTrackId, pitch: Number(key.dataset.pitch) }
        : null;
    });
    return (
      <div
        ref={ref}
        className="editor-piano-keyboard-scroll"
        style={{ "--keyboard-width": `${PIANO_KEYBOARD_WIDTH}px` }}
        aria-hidden
        {...dropProps}
      >
        <div
          className="editor-piano-keyboard"
          style={{ "--keyboard-height": `${rollHeight}px` }}
        >
          {visiblePitches.map((pitch) => {
            const label = sampleNames?.get(pitch) ?? (drumKit && kitDrumName(drumKit, pitch)) ?? cNoteLabel(pitch);
            return (
              <div
                key={pitch}
                data-pitch={pitch}
                title={sampleNames?.get(pitch)}
                className={cn(
                  "editor-piano-key",
                  drumKit ? "is-white" : pianoRollRowClassName(pitch, projectKey, scale),
                  auditionEnabled && "can-audition",
                  pressedPitch === pitch && "is-pressed",
                  dropTarget?.pitch === pitch && "is-drop-target",
                )}
                style={{
                  "--key-top": `${pitchToY(pitch, rowHeight)}px`,
                  "--key-height": `${rowHeight}px`,
                }}
                onPointerDown={
                  auditionEnabled
                    ? (event) => onKeyPointerDown?.(pitch, event)
                    : undefined
                }
                onPointerUp={
                  auditionEnabled
                    ? (event) => onKeyPointerUp?.(pitch, event)
                    : undefined
                }
                onPointerCancel={
                  auditionEnabled ? () => onKeyPointerCancel?.(pitch) : undefined
                }
              >
                {label && <span className="editor-piano-key-label">{label}</span>}
              </div>
            );
          })}
        </div>
      </div>
    );
  },
);
