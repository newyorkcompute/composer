"use client";

import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { audioClipLoopSeparatorBeats, type AudioClip } from "@composer/song";
import {
  audioFadeInSliderBounds,
  audioFadeOutSliderBounds,
  audioLoopEndSliderBounds,
  audioTrimEndSliderBounds,
  audioTrimStartSliderBounds,
  type AudioClipTrimOptions,
} from "@/lib/editor/audio-clip-control-keyboard";
import {
  audioFadeInHandleLeftPx,
  audioFadeOutHandleRightPx,
} from "@/lib/editor/audio-clip-control-layout";
import { HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR } from "@/lib/editor/zoom";
import { AudioClipWaveform } from "./AudioClipWaveform";
import { ClipBlockRightEdgeHandles } from "./ClipBlockRightEdgeHandles";
import { ClipLoopSeparators } from "./ClipLoopSeparators";

export type ClipBlockAudioLayerProps = {
  clipId: string;
  clipColor: string;
  audioClip: AudioClip;
  durationBeats: number;
  clipWidthPx: number;
  tempoBpm: number;
  cacheNamespace?: string;
  isDragging: boolean;
  isPreview: boolean;
  isLocked: boolean;
  showControls: boolean;
  audioTrimOptions: AudioClipTrimOptions | null;
  onClipPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onClipKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void;
};

export function ClipBlockAudioLayer({
  clipId,
  clipColor,
  audioClip,
  durationBeats,
  clipWidthPx,
  tempoBpm,
  cacheNamespace,
  isDragging,
  isPreview,
  isLocked,
  showControls,
  audioTrimOptions,
  onClipPointerDown,
  onClipKeyDown,
}: ClipBlockAudioLayerProps) {
  const fadeInBeats = audioClip.fadeInBeats ?? 0;
  const fadeOutBeats = audioClip.fadeOutBeats ?? 0;
  const fadeInLeftPx = audioFadeInHandleLeftPx(fadeInBeats, durationBeats, clipWidthPx);
  const fadeOutRightPx = audioFadeOutHandleRightPx(fadeOutBeats, durationBeats, clipWidthPx);
  const loopSeparators = audioClipLoopSeparatorBeats(audioClip);
  const trimStartBounds =
    audioTrimOptions ? audioTrimStartSliderBounds(audioClip, audioTrimOptions) : null;
  const trimEndBounds =
    audioTrimOptions ? audioTrimEndSliderBounds(audioClip, audioTrimOptions) : null;
  const loopEndBounds =
    audioTrimOptions ? audioLoopEndSliderBounds(audioClip, audioTrimOptions) : null;
  const fadeInBounds = audioFadeInSliderBounds(audioClip);
  const fadeOutBounds = audioFadeOutSliderBounds(audioClip);

  return (
    <>
      <AudioClipWaveform
        clipId={clipId}
        accentColor={clipColor}
        assetPath={audioClip.assetPath}
        cacheNamespace={cacheNamespace}
        sourceOffsetBeats={audioClip.sourceOffsetBeats ?? 0}
        reversedFromBeats={audioClip.reversedFromBeats}
        timing={audioClip.timing}
        durationBeats={durationBeats}
        loopLengthBeats={audioClip.loopLengthBeats}
        tempoBpm={tempoBpm}
        gain={audioClip.gain}
        fadeInBeats={audioClip.fadeInBeats}
        fadeOutBeats={audioClip.fadeOutBeats}
        alignment={audioClip.alignment}
        className="editor-clip-waveform"
      />
      <ClipLoopSeparators
        beats={loopSeparators}
        durationBeats={durationBeats}
        clipWidthPx={clipWidthPx}
      />
      {!isPreview && !isLocked && (
        <ClipBlockRightEdgeHandles
          trimAction="trim-end"
          isDragging={isDragging}
          onClipPointerDown={onClipPointerDown}
          loopSlider={
            showControls && loopEndBounds
              ? { bounds: loopEndBounds, onKeyDown: onClipKeyDown }
              : null
          }
          trimSlider={
            showControls && trimEndBounds
              ? { bounds: trimEndBounds, onKeyDown: onClipKeyDown }
              : null
          }
        />
      )}
      {showControls && (
        <>
          <span
            // eslint-disable-next-line no-restricted-syntax -- dragged on the clip's edge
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
            // eslint-disable-next-line no-restricted-syntax -- dragged on the clip's edge
            role="slider"
            tabIndex={0}
            className="editor-clip-fade-handle"
            style={{
              "--fade-in-left": `calc(${fadeInLeftPx}px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1))`,
            }}
            data-clip-action="fade-in"
            onPointerDown={onClipPointerDown}
            onKeyDown={onClipKeyDown}
            aria-label="Fade in"
            aria-orientation="horizontal"
            aria-valuemin={fadeInBounds.min}
            aria-valuemax={fadeInBounds.max}
            aria-valuenow={fadeInBounds.now}
            aria-valuetext={`${fadeInBounds.now.toFixed(2)} beats`}
          />
          <span
            // eslint-disable-next-line no-restricted-syntax -- dragged on the clip's edge
            role="slider"
            tabIndex={0}
            className="editor-clip-fade-handle editor-clip-fade-out"
            style={{
              "--fade-out-right": `calc(${fadeOutRightPx}px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1))`,
            }}
            data-clip-action="fade-out"
            onPointerDown={onClipPointerDown}
            onKeyDown={onClipKeyDown}
            aria-label="Fade out"
            aria-orientation="horizontal"
            aria-valuemin={fadeOutBounds.min}
            aria-valuemax={fadeOutBounds.max}
            aria-valuenow={fadeOutBounds.now}
            aria-valuetext={`${fadeOutBounds.now.toFixed(2)} beats`}
          />
        </>
      )}
    </>
  );
}
