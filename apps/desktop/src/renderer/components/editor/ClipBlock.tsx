"use client";

import {
  memo,
  useMemo,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { getMidiClipMiniNoteRects } from "@/lib/editor/clip-edit";
import {
  audioFadeInSliderBounds,
  audioFadeOutSliderBounds,
  audioTrimEndSliderBounds,
  audioTrimStartSliderBounds,
  type AudioClipTrimOptions,
} from "@/lib/editor/audio-clip-control-keyboard";
import {
  audioFadeInHandleLeftPx,
  audioFadeOutHandleRightPx,
} from "@/lib/editor/audio-clip-control-layout";
import { clipAccessibilitySemantics } from "@/lib/editor/clip-accessibility";
import { beatToPx, HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR } from "@/lib/editor/zoom";
import { isMidiClipLooping, normalizeMidiClipLoop } from "@/lib/project";
import type { AudioClip, MidiClip, Track } from "@/lib/project";
import { resolveArrangementClipBackgroundColor } from "@/lib/editor/arrangement-clip-color";
import { AudioClipWaveform } from "./AudioClipWaveform";

export type ClipBlockProps = {
  clip: MidiClip | AudioClip;
  track: Track;
  isSelected: boolean;
  isDragging: boolean;
  isPreview: boolean;
  isLocked: boolean;
  trackRowHeight: number;
  pixelsPerBeat: number;
  tempoBpm: number;
  cacheNamespace?: string;
  projectMaxBeat: number;
  audioSnap: number | null;
  audioSourceDurationBeats: number | null;
  onClipElement?: (element: HTMLElement | null) => void;
  onClipPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onClipDoubleClick: (event: ReactMouseEvent<HTMLElement>) => void;
  onClipKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void;
};

export const ClipBlock = memo(function ClipBlock({
  clip,
  track,
  isSelected,
  isDragging,
  isPreview,
  isLocked,
  trackRowHeight,
  pixelsPerBeat,
  tempoBpm,
  cacheNamespace,
  projectMaxBeat,
  audioSnap,
  audioSourceDurationBeats,
  onClipElement,
  onClipPointerDown,
  onClipDoubleClick,
  onClipKeyDown,
}: ClipBlockProps) {
  const left = beatToPx(clip.startBeat, pixelsPerBeat);
  const width = beatToPx(clip.durationBeats, pixelsPerBeat);
  const clipWidthPx = Math.max(width, 24);
  const isMidi = track.kind === "midi";
  const isAudio = track.kind === "audio";
  const midiClip = isMidi ? (clip as MidiClip) : null;
  const audioClip = isAudio ? (clip as AudioClip) : null;
  const noteRects = midiClip ? getMidiClipMiniNoteRects(midiClip) : [];
  const loop = midiClip ? normalizeMidiClipLoop(midiClip) : null;
  const fadeInBeats = audioClip?.fadeInBeats ?? 0;
  const fadeOutBeats = audioClip?.fadeOutBeats ?? 0;
  const fadeInLeftPx = audioFadeInHandleLeftPx(
    fadeInBeats,
    clip.durationBeats,
    clipWidthPx,
  );
  const fadeOutRightPx = audioFadeOutHandleRightPx(
    fadeOutBeats,
    clip.durationBeats,
    clipWidthPx,
  );
  const audioTrimOptions = useMemo((): AudioClipTrimOptions | null => {
    if (!audioClip || !isSelected || isPreview || isLocked) return null;
    return {
      maxBeat: projectMaxBeat,
      snap: audioSnap,
      sourceDurationBeats: audioSourceDurationBeats,
    };
  }, [
    audioClip,
    audioSnap,
    audioSourceDurationBeats,
    isLocked,
    isPreview,
    isSelected,
    projectMaxBeat,
  ]);
  const trimStartBounds =
    audioClip && audioTrimOptions
      ? audioTrimStartSliderBounds(audioClip, audioTrimOptions)
      : null;
  const trimEndBounds =
    audioClip && audioTrimOptions
      ? audioTrimEndSliderBounds(audioClip, audioTrimOptions)
      : null;
  const fadeInBounds = audioClip ? audioFadeInSliderBounds(audioClip) : null;
  const fadeOutBounds = audioClip ? audioFadeOutSliderBounds(audioClip) : null;
  const loopSeparators =
    midiClip && isMidiClipLooping(midiClip) && loop
      ? Array.from(
          {
            length: Math.floor(
              (midiClip.durationBeats - loop.loopOffsetBeats) / loop.loopLengthBeats,
            ),
          },
          (_, index) => loop.loopOffsetBeats + (index + 1) * loop.loopLengthBeats,
        ).filter((beat) => beat < midiClip.durationBeats)
      : [];
  const showAudioControls = isAudio && isSelected && !isPreview && !isLocked;
  const accessibility = clipAccessibilitySemantics({
    clipName: clip.name,
    trackName: track.name,
    selected: isSelected,
    locked: isLocked,
    preview: isPreview,
    hasNestedControls: showAudioControls,
  });

  return (
    <div
      ref={onClipElement}
      role={accessibility.role}
      tabIndex={accessibility.tabIndex}
      className={`editor-clip ${isSelected ? "is-selected" : ""} ${isDragging ? "is-dragging" : ""} ${isPreview ? "is-preview" : ""} ${isLocked ? "is-locked" : ""}`}
      data-clip-id={clip.id}
      data-track-id={track.id}
      data-clip-kind={track.kind}
      data-selected={isSelected ? "true" : "false"}
      data-preview={isPreview ? "true" : "false"}
      data-locked={isLocked ? "true" : "false"}
      data-ai-generated={audioClip?.generationMetadata ? "true" : "false"}
      style={{
        left: `calc(${left}px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1))`,
        width: `max(calc(${width}px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1)), 24px)`,
        backgroundColor: resolveArrangementClipBackgroundColor(track.kind),
      }}
      data-clip-action="move"
      onPointerDown={onClipPointerDown}
      onDoubleClick={onClipDoubleClick}
      onKeyDown={onClipKeyDown}
      aria-pressed={accessibility.ariaPressed}
      aria-label={accessibility.ariaLabel}
    >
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
      {audioClip && (
        <AudioClipWaveform
          assetPath={audioClip.assetPath}
          cacheNamespace={cacheNamespace}
          sourceOffsetBeats={audioClip.sourceOffsetBeats ?? 0}
          durationBeats={clip.durationBeats}
          tempoBpm={tempoBpm}
          fadeInBeats={audioClip.fadeInBeats}
          fadeOutBeats={audioClip.fadeOutBeats}
          className="editor-clip-waveform"
        />
      )}
      {loopSeparators.map((beat) => (
        <span
          key={beat}
          className="editor-clip-loop-separator"
          style={{ left: `${(beat / clip.durationBeats) * 100}%` }}
          aria-hidden
        />
      ))}
      <span className="editor-clip-label">
        {audioClip?.generationMetadata && (
          <span className="editor-clip-ai-badge">AI</span>
        )}
        <span className="editor-clip-label-text">{clip.name}</span>
      </span>
      {showAudioControls && (
        <>
          <span
            role="slider"
            tabIndex={0}
            className="editor-clip-trim-handle trim-start"
            data-clip-action="trim-start"
            onPointerDown={onClipPointerDown}
            onKeyDown={onClipKeyDown}
            aria-label="Trim start"
            aria-orientation="horizontal"
            aria-valuemin={trimStartBounds?.min}
            aria-valuemax={trimStartBounds?.max}
            aria-valuenow={trimStartBounds?.now}
            aria-valuetext={`${trimStartBounds?.now.toFixed(2)} beats`}
          />
          <span
            role="slider"
            tabIndex={0}
            className="editor-clip-trim-handle trim-end"
            data-clip-action="trim-end"
            onPointerDown={onClipPointerDown}
            onKeyDown={onClipKeyDown}
            aria-label="Trim end"
            aria-orientation="horizontal"
            aria-valuemin={trimEndBounds?.min}
            aria-valuemax={trimEndBounds?.max}
            aria-valuenow={trimEndBounds?.now}
            aria-valuetext={`${trimEndBounds?.now.toFixed(2)} beats`}
          />
          <span
            role="slider"
            tabIndex={0}
            className="editor-clip-fade-handle editor-clip-fade-in"
            style={{
              left: `calc(${fadeInLeftPx}px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1))`,
            }}
            data-clip-action="fade-in"
            onPointerDown={onClipPointerDown}
            onKeyDown={onClipKeyDown}
            aria-label="Fade in"
            aria-orientation="horizontal"
            aria-valuemin={fadeInBounds?.min}
            aria-valuemax={fadeInBounds?.max}
            aria-valuenow={fadeInBounds?.now}
            aria-valuetext={`${fadeInBounds?.now.toFixed(2)} beats`}
          />
          <span
            role="slider"
            tabIndex={0}
            className="editor-clip-fade-handle editor-clip-fade-out"
            style={{
              right: `calc(${fadeOutRightPx}px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1))`,
            }}
            data-clip-action="fade-out"
            onPointerDown={onClipPointerDown}
            onKeyDown={onClipKeyDown}
            aria-label="Fade out"
            aria-orientation="horizontal"
            aria-valuemin={fadeOutBounds?.min}
            aria-valuemax={fadeOutBounds?.max}
            aria-valuenow={fadeOutBounds?.now}
            aria-valuetext={`${fadeOutBounds?.now.toFixed(2)} beats`}
          />
        </>
      )}
      {midiClip && !isPreview && !isLocked && (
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
    </div>
  );
});
