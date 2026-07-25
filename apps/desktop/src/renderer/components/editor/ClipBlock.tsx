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
import type { AudioClip, MidiClip, MidiNote, Track, TrackId } from "@/lib/project";
import { resolveArrangementClipBackgroundColor } from "@/lib/editor/arrangement-clip-color";
import { AudioClipWaveform } from "./AudioClipWaveform";

export type ClipBlockTrackKind = Track["kind"];

export type ClipBlockProps = {
  clip: MidiClip | AudioClip;
  trackId: TrackId;
  trackKind: ClipBlockTrackKind;
  trackName: string;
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

function midiNotesAreEqual(
  prev: readonly MidiNote[],
  next: readonly MidiNote[],
): boolean {
  if (prev.length !== next.length) return false;
  for (let index = 0; index < prev.length; index += 1) {
    const prevNote = prev[index];
    const nextNote = next[index];
    if (
      prevNote.id !== nextNote.id ||
      prevNote.startBeat !== nextNote.startBeat ||
      prevNote.durationBeats !== nextNote.durationBeats ||
      prevNote.pitch !== nextNote.pitch ||
      prevNote.velocity !== nextNote.velocity
    ) {
      return false;
    }
  }
  return true;
}

function midiClipsAreVisuallyEqual(prev: MidiClip, next: MidiClip): boolean {
  return (
    prev.id === next.id &&
    prev.name === next.name &&
    prev.startBeat === next.startBeat &&
    prev.durationBeats === next.durationBeats &&
    prev.locked === next.locked &&
    (prev.loopOffsetBeats ?? 0) === (next.loopOffsetBeats ?? 0) &&
    (prev.loopLengthBeats ?? 0) === (next.loopLengthBeats ?? 0) &&
    midiNotesAreEqual(prev.notes, next.notes)
  );
}

function audioClipsAreVisuallyEqual(prev: AudioClip, next: AudioClip): boolean {
  return (
    prev.id === next.id &&
    prev.name === next.name &&
    prev.startBeat === next.startBeat &&
    prev.durationBeats === next.durationBeats &&
    prev.locked === next.locked &&
    prev.assetPath === next.assetPath &&
    (prev.sourceOffsetBeats ?? 0) === (next.sourceOffsetBeats ?? 0) &&
    prev.fadeInBeats === next.fadeInBeats &&
    prev.fadeOutBeats === next.fadeOutBeats &&
    Boolean(prev.generationMetadata) === Boolean(next.generationMetadata)
  );
}

function clipsAreVisuallyEqual(
  prev: MidiClip | AudioClip,
  next: MidiClip | AudioClip,
  trackKind: ClipBlockTrackKind,
): boolean {
  if (prev.id !== next.id) return false;
  if (trackKind === "midi") {
    return midiClipsAreVisuallyEqual(prev as MidiClip, next as MidiClip);
  }
  return audioClipsAreVisuallyEqual(prev as AudioClip, next as AudioClip);
}

function clipBlockPropsAreEqual(
  prev: ClipBlockProps,
  next: ClipBlockProps,
): boolean {
  if (
    prev.isSelected !== next.isSelected ||
    prev.isDragging !== next.isDragging ||
    prev.isPreview !== next.isPreview ||
    prev.isLocked !== next.isLocked ||
    prev.trackRowHeight !== next.trackRowHeight ||
    prev.pixelsPerBeat !== next.pixelsPerBeat ||
    prev.tempoBpm !== next.tempoBpm ||
    prev.cacheNamespace !== next.cacheNamespace ||
    prev.trackId !== next.trackId ||
    prev.trackKind !== next.trackKind ||
    prev.trackName !== next.trackName
  ) {
    return false;
  }

  if (!clipsAreVisuallyEqual(prev.clip, next.clip, prev.trackKind)) {
    return false;
  }

  if (
    next.isSelected &&
    next.trackKind === "audio" &&
    !next.isPreview &&
    !next.isLocked
  ) {
    return (
      prev.projectMaxBeat === next.projectMaxBeat &&
      prev.audioSnap === next.audioSnap &&
      prev.audioSourceDurationBeats === next.audioSourceDurationBeats
    );
  }

  return true;
}

export const ClipBlock = memo(function ClipBlock({
  clip,
  trackId,
  trackKind,
  trackName,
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
  const isMidi = trackKind === "midi";
  const isAudio = trackKind === "audio";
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
    trackName,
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
      data-track-id={trackId}
      data-clip-kind={trackKind}
      data-selected={isSelected ? "true" : "false"}
      data-preview={isPreview ? "true" : "false"}
      data-locked={isLocked ? "true" : "false"}
      data-ai-generated={audioClip?.generationMetadata ? "true" : "false"}
      style={{
        left: `calc(${left}px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1))`,
        width: `max(calc(${width}px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1)), 24px)`,
        backgroundColor: resolveArrangementClipBackgroundColor(trackKind),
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
          clipId={clip.id}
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
}, clipBlockPropsAreEqual);
