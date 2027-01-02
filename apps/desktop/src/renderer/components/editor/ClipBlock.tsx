"use client";

import {
  memo,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR } from "@/lib/editor/zoom";
import type { AudioClip, MidiClip, Track, TrackId } from "@composer/song";
import { resolveArrangementClipBackgroundColor } from "@/lib/editor/arrangement-clip-color";
import { ClipBlockAudioLayer } from "./ClipBlockAudioLayer";
import { ClipBlockMidiLayer } from "./ClipBlockMidiLayer";
import { clipBlockPropsAreEqual } from "./clip-block-memo";
import { useClipBlockViewModel } from "./useClipBlockViewModel";

export type ClipBlockTrackKind = Track["kind"];

export type ClipBlockProps = {
  clip: MidiClip | AudioClip;
  /** What to draw inside. While the clip moves, this stays the clip from before, so it is drawn once. */
  contents: MidiClip | AudioClip;
  trackId: TrackId;
  trackKind: ClipBlockTrackKind;
  trackName: string;
  /** Stable accent that follows the track across reorders. */
  trackAccentColor?: string;
  isSelected: boolean;
  isDragging: boolean;
  isPreview: boolean;
  isLocked: boolean;
  trackRowHeight: number;
  pixelsPerBeat: number;
  /** From the start of this clip to the start of the next, or Infinity for the last. */
  beatsToNextClip: number;
  tempoBpm: number;
  cacheNamespace?: string;
  projectMaxBeat: number;
  audioSnap: number | null;
  audioSourceDurationBeats: number | null;
  onClipElement?: (element: HTMLElement | null) => void;
  onClipPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onClipDoubleClick: (event: ReactMouseEvent<HTMLElement>) => void;
  onClipKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void;
  onClipContextMenu?: (event: ReactMouseEvent<HTMLElement>) => void;
};

export const ClipBlock = memo(function ClipBlock(props: ClipBlockProps) {
  const {
    clip,
    trackId,
    trackKind,
    trackAccentColor,
    isDragging,
    isPreview,
    isLocked,
    tempoBpm,
    cacheNamespace,
    onClipElement,
    onClipPointerDown,
    onClipDoubleClick,
    onClipKeyDown,
    onClipContextMenu,
  } = props;
  const {
    left,
    width,
    minWidthPx,
    clipWidthPx,
    midiClip,
    audioClip,
    audioTrimOptions,
    showAudioControls,
    accessibility,
  } = useClipBlockViewModel(props);
  const clipColor = resolveArrangementClipBackgroundColor(
    trackKind,
    clip.color,
    trackAccentColor,
  );

  return (
    <div
      ref={onClipElement}
      role={accessibility.role}
      tabIndex={0}
      className={`editor-clip ${props.isSelected ? "is-selected" : ""} ${isDragging ? "is-dragging" : ""} ${isPreview ? "is-preview" : ""}`}
      data-clip-id={clip.id}
      data-track-id={trackId}
      data-clip-kind={trackKind}
      data-selected={props.isSelected ? "true" : "false"}
      data-preview={isPreview ? "true" : "false"}
      data-locked={isLocked ? "true" : "false"}
      data-ai-generated={audioClip?.generationMetadata ? "true" : "false"}
      style={{
        "--clip-left": `calc(${left}px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1))`,
        "--clip-width": `max(calc(${width}px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1)), ${minWidthPx}px)`,
        "--clip-color": clipColor,
      }}
      data-clip-action="move"
      onPointerDown={onClipPointerDown}
      onDoubleClick={onClipDoubleClick}
      onContextMenu={onClipContextMenu}
      onKeyDown={onClipKeyDown}
      aria-pressed={accessibility.ariaPressed}
      aria-label={accessibility.ariaLabel}
      title={clip.name}
    >
      {midiClip && (
        <ClipBlockMidiLayer
          midiClip={midiClip}
          durationBeats={clip.durationBeats}
          clipWidthPx={clipWidthPx}
          trackRowHeight={props.trackRowHeight}
          isDragging={isDragging}
          isPreview={isPreview}
          isLocked={isLocked}
          onClipPointerDown={onClipPointerDown}
        />
      )}
      {audioClip && (
        <ClipBlockAudioLayer
          clipId={clip.id}
          clipColor={clipColor}
          audioClip={audioClip}
          durationBeats={clip.durationBeats}
          clipWidthPx={clipWidthPx}
          tempoBpm={tempoBpm}
          cacheNamespace={cacheNamespace}
          isDragging={isDragging}
          isPreview={isPreview}
          isLocked={isLocked}
          showControls={showAudioControls}
          audioTrimOptions={audioTrimOptions}
          onClipPointerDown={onClipPointerDown}
          onClipKeyDown={onClipKeyDown}
        />
      )}
      <span className="editor-clip-label">
        {audioClip?.generationMetadata && (
          <span className="editor-clip-ai-badge">AI</span>
        )}
        <span className="editor-clip-label-text">{clip.name}</span>
      </span>
    </div>
  );
}, clipBlockPropsAreEqual);
