"use client";

import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useArrangementScrollViewport } from "@/hooks/useArrangementScrollViewport";
import { useArrangementSession, useSetSelectionBarRange } from "@/hooks/useArrangementSession";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import { useImperativePlayhead } from "@/hooks/useImperativePlayhead";
import { useProjectStore } from "@/hooks/useProjectStore";
import {
  buildClipGroupMovePatches,
  getClipsInMarquee,
  getMidiClipMiniNoteRects,
  movePreviewFingerprint,
  normalizeBeatInterval,
  normalizeTrackIndexInterval,
  projectEndBeat,
  resizeMidiClipContent,
  resizeMidiClipLoop,
  snapBeatForMode,
  snapBeatsForMode,
  type ClipGroupItem,
} from "@/lib/editor/clip-edit";
import type { ArrangementClipCommands } from "@/hooks/useArrangementClipCommands";
import {
  applyAudioClipControlKeyboard,
  audioFadeInSliderBounds,
  audioFadeOutSliderBounds,
  audioTrimEndSliderBounds,
  audioTrimStartSliderBounds,
  parseAudioClipControlKeyboard,
  type AudioClipControlKind,
  type AudioClipTrimOptions,
} from "@/lib/editor/audio-clip-control-keyboard";
import {
  audioFadeInHandleLeftPx,
  audioFadeOutHandleRightPx,
} from "@/lib/editor/audio-clip-control-layout";
import { clipAccessibilitySemantics } from "@/lib/editor/clip-accessibility";
import {
  audioSourceDurationBeats,
  setAudioClipFadeIn,
  setAudioClipFadeOut,
  trimAudioClipEnd,
  trimAudioClipStart,
} from "@/lib/editor/audio-clip-edit";
import { isTrackAudible } from "@/lib/audio/track-audible";
import { waveformCache } from "@/lib/audio/waveform-cache";
import { resolveClipDragFlushClient } from "@/lib/editor/clip-drag-flush";
import {
  focusClipById,
  setActiveEditingSurface,
} from "@/lib/editor/active-editing-surface";
import { hasExceededDragThreshold } from "@/lib/editor/piano-roll-note-edit";
import {
  beatToPx,
  barToPx,
  barGridBackground,
  HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR,
  pointerXToContentPx,
  pxToBeat,
} from "@/lib/editor/zoom";
import { isMidiClipLooping, isPreviewOnlyClip, normalizeMidiClipLoop } from "@/lib/project";
import type {
  AudioClip,
  BarRange,
  ClipId,
  MidiClip,
  Selection,
  Track,
  TrackId,
} from "@/lib/project";
import { filterClipsInViewport } from "@/lib/editor/viewport-window";
import { resolveArrangementClipBackgroundColor } from "@/lib/editor/arrangement-clip-color";
import {
  resolveAudioGenerationBarRange,
  type AudioGenerationTarget,
} from "@/lib/music/audio-generation-preview";
import {
  resizeAudioGenerationRangeEnd,
  resizeAudioGenerationRangeStart,
} from "@/lib/music/audio-generation-range";
import {
  buildBaselinePreviewMap,
  clearGeometricClipPreview,
  isGeometricDragMode,
  paintGeometricClipPreview,
  previewClipIdKey,
  type MovePreviewEntry,
} from "@/lib/editor/clip-geometric-preview";
import { AudioClipWaveform } from "./AudioClipWaveform";

type ClipDragMode =
  | "move"
  | "loop-end"
  | "content-end"
  | "trim-start"
  | "trim-end"
  | "fade-in"
  | "fade-out";

const AUDIO_EDIT_MODES: readonly ClipDragMode[] = [
  "trim-start",
  "trim-end",
  "fade-in",
  "fade-out",
];

const MIDI_EDGE_EDIT_MODES: readonly ClipDragMode[] = ["loop-end", "content-end"];

function isAudioEditMode(mode: ClipDragMode): boolean {
  return AUDIO_EDIT_MODES.includes(mode);
}

function isMidiEdgeEditMode(mode: ClipDragMode): boolean {
  return MIDI_EDGE_EDIT_MODES.includes(mode);
}

type ClipDragState = {
  mode: ClipDragMode;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  lastClientX: number;
  didDrag: boolean;
  canDrag: boolean;
  additive: boolean;
  trackId: TrackId;
  clipId: ClipId;
  startDurationBeats: number;
  moveItems: readonly ClipGroupItem[];
  midiSourceClip: MidiClip | null;
  audioSourceClip: AudioClip | null;
  sourceDurationBeats: number | null;
  startFadeInBeats: number;
  startFadeOutBeats: number;
  previewByClipId: Map<ClipId, MovePreviewEntry>;
  pendingMoveClient: { clientX: number; clientY: number } | null;
  movePreviewRafId: number | null;
  lastPreviewFingerprint: string | null;
  windowHandlers: {
    move: (event: PointerEvent) => void;
    up: (event: PointerEvent) => void;
    cancel: (event: PointerEvent) => void;
  };
};

type MarqueeDragState = {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startBeat: number;
  startTrackIndex: number;
  didMarquee: boolean;
  additive: boolean;
  preSelection: readonly ClipId[];
  previewClipIds: ClipId[];
  pendingClient: { clientX: number; clientY: number } | null;
  rafId: number | null;
  windowHandlers: {
    move: (event: PointerEvent) => void;
    up: (event: PointerEvent) => void;
    cancel: (event: PointerEvent) => void;
  };
};

type MarqueeRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

type LaneContextMenuState = {
  trackId: TrackId;
  trackIndex: number;
  beat: number;
  x: number;
  y: number;
};

type AudioGenerationDraftDragState = {
  pointerId: number;
  handlers: {
    move: (event: PointerEvent) => void;
    up: (event: PointerEvent) => void;
    cancel: (event: PointerEvent) => void;
  };
};

function buildClipGroupItems(tracks: readonly Track[]): ClipGroupItem[] {
  const items: ClipGroupItem[] = [];
  tracks.forEach((track, trackIndex) => {
    for (const clip of track.clips) {
      items.push({
        kind: track.kind,
        trackId: track.id,
        trackIndex,
        clip,
      });
    }
  });
  return items;
}

function selectionForClipIds(
  tracks: readonly Track[],
  clipIds: readonly ClipId[],
): Pick<Selection, "trackIds" | "clipIds" | "noteIds"> {
  const selected = new Set(clipIds);
  const trackIds = new Set<TrackId>();
  for (const track of tracks) {
    for (const clip of track.clips) {
      if (selected.has(clip.id)) {
        trackIds.add(track.id);
      }
    }
  }
  return {
    trackIds: [...trackIds],
    clipIds: [...clipIds],
    noteIds: [],
  };
}

function applyClipClickSelection(
  clipId: ClipId,
  trackId: TrackId,
  tracks: readonly Track[],
  selection: Selection,
  additive: boolean,
): Selection {
  if (!additive) {
    return {
      ...selection,
      ...selectionForClipIds(tracks, [clipId]),
    };
  }

  const hasClip = selection.clipIds.includes(clipId);
  const clipIds = hasClip
    ? selection.clipIds.filter((id) => id !== clipId)
    : [...selection.clipIds, clipId];

  return {
    ...selection,
    ...selectionForClipIds(tracks, clipIds),
  };
}

function applyMarqueeClipSelection(
  existingIds: readonly ClipId[],
  marqueeIds: readonly ClipId[],
  additive: boolean,
): ClipId[] {
  if (!additive) return [...marqueeIds];

  const next = new Set(existingIds);
  for (const id of marqueeIds) {
    if (next.has(id)) next.delete(id);
    else next.add(id);
  }
  return [...next];
}

function normalizeMarqueeRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  bounds: { width: number; height: number },
): MarqueeRect {
  const left = Math.max(0, Math.min(x1, x2));
  const top = Math.max(0, Math.min(y1, y2));
  const right = Math.min(bounds.width, Math.max(x1, x2));
  const bottom = Math.min(bounds.height, Math.max(y1, y2));
  return {
    left,
    top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

function resolveClipFromElement(
  element: HTMLElement,
  tracks: readonly Track[],
): { track: Track; clip: MidiClip | AudioClip } | null {
  const clipElement = element.closest("[data-clip-id]") as HTMLElement | null;
  if (!clipElement) return null;

  const clipId = clipElement.dataset.clipId as ClipId | undefined;
  const trackId = clipElement.dataset.trackId as TrackId | undefined;
  if (!clipId || !trackId) return null;

  const track = tracks.find((candidate) => candidate.id === trackId);
  if (!track) return null;

  const clip = track.clips.find((candidate) => candidate.id === clipId);
  if (!clip) return null;

  return { track, clip };
}

function isClipDragMode(value: string): value is ClipDragMode {
  return (
    value === "move" ||
    value === "loop-end" ||
    value === "content-end" ||
    value === "trim-start" ||
    value === "trim-end" ||
    value === "fade-in" ||
    value === "fade-out"
  );
}

function isAudioClipControlKind(value: string): value is AudioClipControlKind {
  return (
    value === "trim-start" ||
    value === "trim-end" ||
    value === "fade-in" ||
    value === "fade-out"
  );
}

function ClipLanePlayhead({ pixelsPerBeat }: { pixelsPerBeat: number }) {
  const playheadRef = useRef<HTMLDivElement>(null);
  useImperativePlayhead(playheadRef, { pixelsPerBeat });

  return <div ref={playheadRef} className="editor-playhead" aria-hidden />;
}

const ClipBlock = memo(function ClipBlock({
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
}: {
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
}) {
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

export function ClipLane({
  commands,
  onClipOpen,
  onGenerateAudioHere,
  audioGenerationDraft,
  onAudioGenerationDraftRangeChange,
}: {
  commands: ArrangementClipCommands;
  onClipOpen?: () => void;
  onGenerateAudioHere?: (target: AudioGenerationTarget) => void;
  audioGenerationDraft?: AudioGenerationTarget | null;
  onAudioGenerationDraftRangeChange?: (barRange: BarRange) => void;
}) {
  const { project, store, dispatch } = useProjectStore();
  const { snapMode } = useArrangementSession();
  const setSelectionBarRange = useSetSelectionBarRange();
  const { pixelsPerBeat, trackRowHeight } = useArrangementZoom();
  const { beatsPerBar } = project.timeSignature;
  const totalWidth = barToPx(project.lengthBars, beatsPerBar, pixelsPerBeat);
  const gridBackground = barGridBackground(beatsPerBar, pixelsPerBeat);

  const clipAreaRef = useRef<HTMLDivElement>(null);
  const clipDragRef = useRef<ClipDragState | null>(null);
  const clipElementsByIdRef = useRef(new Map<ClipId, HTMLElement>());
  const movePreviewReactIdsRef = useRef<string | null>(null);
  const marqueeDragRef = useRef<MarqueeDragState | null>(null);
  const audioGenerationDraftDragRef =
    useRef<AudioGenerationDraftDragState | null>(null);
  const suppressLaneClickRef = useRef(false);
  const projectRef = useRef(project);
  const storeRef = useRef(store);
  const dispatchRef = useRef(dispatch);
  const pixelsPerBeatRef = useRef(pixelsPerBeat);
  const trackRowHeightRef = useRef(trackRowHeight);
  const snapModeRef = useRef(snapMode);

  projectRef.current = project;
  storeRef.current = store;
  dispatchRef.current = dispatch;
  pixelsPerBeatRef.current = pixelsPerBeat;
  trackRowHeightRef.current = trackRowHeight;
  snapModeRef.current = snapMode;

  const [movePreviewByClipId, setMovePreviewByClipId] = useState<Map<ClipId, MovePreviewEntry> | null>(
    null,
  );
  const [marqueeRect, setMarqueeRect] = useState<MarqueeRect | null>(null);
  const [marqueePreviewClipIds, setMarqueePreviewClipIds] = useState<readonly ClipId[] | null>(
    null,
  );
  const [laneMenu, setLaneMenu] = useState<LaneContextMenuState | null>(null);

  const clipGroupItems = useMemo(
    () => buildClipGroupItems(project.tracks),
    [project.tracks],
  );

  useEffect(() => {
    if (!laneMenu) return;
    const close = () => setLaneMenu(null);
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
    };
  }, [laneMenu]);

  const finishAudioGenerationDraftDrag = useCallback((pointerId?: number) => {
    const active = audioGenerationDraftDragRef.current;
    if (!active || (pointerId !== undefined && active.pointerId !== pointerId)) {
      return;
    }
    window.removeEventListener("pointermove", active.handlers.move);
    window.removeEventListener("pointerup", active.handlers.up);
    window.removeEventListener("pointercancel", active.handlers.cancel);
    audioGenerationDraftDragRef.current = null;
  }, []);

  useEffect(
    () => () => {
      finishAudioGenerationDraftDrag();
    },
    [finishAudioGenerationDraftDrag],
  );

  const beginAudioGenerationDraftDrag = useCallback(
    (
      event: ReactPointerEvent<HTMLButtonElement>,
      edge: "start" | "end",
    ) => {
      if (
        event.button !== 0 ||
        !audioGenerationDraft ||
        !onAudioGenerationDraftRangeChange
      ) {
        return;
      }
      const area = clipAreaRef.current;
      if (!area) return;

      event.preventDefault();
      event.stopPropagation();
      finishAudioGenerationDraftDrag();
      const pointerId = event.pointerId;
      event.currentTarget.setPointerCapture(pointerId);
      const initialRange = audioGenerationDraft.barRange;

      const rangeFromPointer = (clientX: number): BarRange => {
        const rawBeat = pxToBeat(
          pointerXToContentPx(clientX, area.getBoundingClientRect().left),
          pixelsPerBeatRef.current,
        );
        return edge === "start"
          ? resizeAudioGenerationRangeStart(
              initialRange,
              rawBeat,
              beatsPerBar,
              project.lengthBars,
            )
          : resizeAudioGenerationRangeEnd(
              initialRange,
              rawBeat,
              beatsPerBar,
              project.lengthBars,
            );
      };

      const handlers = {
        move: (pointerEvent: PointerEvent) => {
          if (pointerEvent.pointerId !== pointerId) return;
          pointerEvent.preventDefault();
          onAudioGenerationDraftRangeChange(
            rangeFromPointer(pointerEvent.clientX),
          );
        },
        up: (pointerEvent: PointerEvent) => {
          if (pointerEvent.pointerId !== pointerId) return;
          onAudioGenerationDraftRangeChange(
            rangeFromPointer(pointerEvent.clientX),
          );
          suppressLaneClickRef.current = true;
          window.setTimeout(() => {
            suppressLaneClickRef.current = false;
          }, 0);
          finishAudioGenerationDraftDrag(pointerId);
        },
        cancel: (pointerEvent: PointerEvent) => {
          finishAudioGenerationDraftDrag(pointerEvent.pointerId);
        },
      };

      audioGenerationDraftDragRef.current = { pointerId, handlers };
      window.addEventListener("pointermove", handlers.move, { passive: false });
      window.addEventListener("pointerup", handlers.up);
      window.addEventListener("pointercancel", handlers.cancel);
    },
    [
      audioGenerationDraft,
      beatsPerBar,
      finishAudioGenerationDraftDrag,
      onAudioGenerationDraftRangeChange,
      project.lengthBars,
    ],
  );

  const handleAudioGenerationDraftHandleKeyDown = useCallback(
    (
      event: ReactKeyboardEvent<HTMLButtonElement>,
      edge: "start" | "end",
    ) => {
      if (
        (event.key !== "ArrowLeft" && event.key !== "ArrowRight") ||
        !audioGenerationDraft ||
        !onAudioGenerationDraftRangeChange
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const direction = event.key === "ArrowLeft" ? -1 : 1;
      const range = audioGenerationDraft.barRange;
      const pointerBar =
        (edge === "start" ? range.startBar : range.endBar) + direction;
      onAudioGenerationDraftRangeChange(
        edge === "start"
          ? resizeAudioGenerationRangeStart(
              range,
              pointerBar * beatsPerBar,
              beatsPerBar,
              project.lengthBars,
            )
          : resizeAudioGenerationRangeEnd(
              range,
              pointerBar * beatsPerBar,
              beatsPerBar,
              project.lengthBars,
            ),
      );
    },
    [
      audioGenerationDraft,
      beatsPerBar,
      onAudioGenerationDraftRangeChange,
      project.lengthBars,
    ],
  );

  const selectedClipIds = project.selection.clipIds;
  const displaySelectedClipIds = marqueePreviewClipIds ?? selectedClipIds;
  const selectedClipIdSet = useMemo(
    () => new Set(displaySelectedClipIds),
    [displaySelectedClipIds],
  );

  const viewport = useArrangementScrollViewport(clipAreaRef, ".editor-clip-scroll-wrap", {
    trackRowHeight,
    pixelsPerBeat,
    trackCount: project.tracks.length,
    maxBeat: projectEndBeat(project.lengthBars, beatsPerBar),
  });

  const alwaysKeepClipIds = useMemo(() => {
    const ids = new Set<string>(displaySelectedClipIds);
    if (movePreviewByClipId) {
      for (const id of movePreviewByClipId.keys()) {
        ids.add(id);
      }
    }
    const active = document.activeElement;
    if (active && clipAreaRef.current?.contains(active)) {
      const clipElement = active.closest("[data-clip-id]") as HTMLElement | null;
      const focusedClipId = clipElement?.dataset.clipId;
      if (focusedClipId) ids.add(focusedClipId);
    }
    return ids;
  }, [displaySelectedClipIds, movePreviewByClipId, viewport.beatRange, viewport.trackIndexRange]);

  const getMovableSelectedItems = useCallback(
    (selectedIds: readonly ClipId[]): ClipGroupItem[] => {
      const selected = new Set(selectedIds);
      return clipGroupItems.filter(
        (item) =>
          selected.has(item.clip.id) &&
          !item.clip.locked &&
          !isPreviewOnlyClip(storeRef.current, item.trackId, item.clip.id),
      );
    },
    [clipGroupItems],
  );

  const resolveMoveItems = useCallback(
    (trackId: TrackId, clipId: ClipId, selectedIds: readonly ClipId[]): ClipGroupItem[] => {
      const isSelected = selectedIds.includes(clipId);
      if (isSelected) {
        const movable = getMovableSelectedItems(selectedIds);
        if (movable.some((item) => item.clip.id === clipId)) return movable;
      }

      const item = clipGroupItems.find(
        (candidate) => candidate.trackId === trackId && candidate.clip.id === clipId,
      );
      if (!item || item.clip.locked || isPreviewOnlyClip(storeRef.current, trackId, clipId)) {
        return [];
      }
      return [item];
    },
    [clipGroupItems, getMovableSelectedItems],
  );

  const setClipSelection = useCallback(
    (clipId: ClipId, trackId: TrackId, additive: boolean) => {
      const currentProject = projectRef.current;
      setActiveEditingSurface("arrangement");
      dispatchRef.current({
        type: "SET_SELECTION",
        selection: applyClipClickSelection(
          clipId,
          trackId,
          currentProject.tracks,
          currentProject.selection,
          additive,
        ),
      });
      focusClipById(clipAreaRef.current, clipId);
    },
    [],
  );

  const setClipIdsSelection = useCallback((clipIds: readonly ClipId[]) => {
    const currentProject = projectRef.current;
    setActiveEditingSurface("arrangement");
    dispatchRef.current({
      type: "SET_SELECTION",
      selection: {
        ...currentProject.selection,
        ...selectionForClipIds(currentProject.tracks, clipIds),
      },
    });
    const primaryClipId = clipIds[clipIds.length - 1];
    if (primaryClipId) {
      focusClipById(clipAreaRef.current, primaryClipId);
    }
  }, []);

  const handleLaneClick = useCallback(
    (beat: number, trackId: TrackId) => {
      const bar = Math.floor(beat / beatsPerBar);
      setActiveEditingSurface("arrangement");
      setSelectionBarRange(
        { startBar: bar, endBar: bar + 4 },
        {
          trackIds: [trackId],
          clipIds: [],
          noteIds: [],
        },
      );
    },
    [beatsPerBar, setSelectionBarRange],
  );

  const selectTrackOnly = useCallback((trackId: TrackId) => {
    const currentProject = projectRef.current;
    setActiveEditingSurface("arrangement");
    dispatchRef.current({
      type: "SET_SELECTION",
      selection: {
        ...currentProject.selection,
        trackIds: [trackId],
        clipIds: [],
        noteIds: [],
      },
    });
  }, []);

  const selectAllClipsOnTrack = useCallback((trackId: TrackId) => {
    const currentProject = projectRef.current;
    const track = currentProject.tracks.find((candidate) => candidate.id === trackId);
    if (!track) return;

    setActiveEditingSurface("arrangement");
    dispatchRef.current({
      type: "SET_SELECTION",
      selection: {
        ...currentProject.selection,
        trackIds: [trackId],
        clipIds: track.clips.map((clip) => clip.id),
        noteIds: [],
      },
    });
  }, []);

  const beatFromContextMenuEvent = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>): number => {
      const rawBeat = pxToBeat(
        pointerXToContentPx(event.clientX, event.currentTarget.getBoundingClientRect().left),
        pixelsPerBeatRef.current,
      );
      return snapBeatForMode(rawBeat, snapModeRef.current, beatsPerBar);
    },
    [beatsPerBar],
  );

  const openLaneContextMenu = useCallback(
    (
      event: ReactMouseEvent<HTMLDivElement>,
      trackIndex: number,
      trackId: TrackId,
    ) => {
      if (event.target !== event.currentTarget) return;
      if (clipDragRef.current || marqueeDragRef.current) return;

      event.preventDefault();
      const track = projectRef.current.tracks[trackIndex];
      if (!track || track.id !== trackId) return;

      const maxBeat = projectEndBeat(projectRef.current.lengthBars, beatsPerBar);
      const beat = Math.min(beatFromContextMenuEvent(event), maxBeat);
      selectTrackOnly(trackId);
      setLaneMenu({
        trackId,
        trackIndex,
        beat,
        x: event.clientX,
        y: event.clientY,
      });
    },
    [beatFromContextMenuEvent, beatsPerBar, selectTrackOnly],
  );

  const applyMovePreview = useCallback(
    (drag: ClipDragState, clientX: number, _clientY: number) => {
      drag.lastClientX = clientX;
      const currentProject = projectRef.current;
      const maxBeat = projectEndBeat(currentProject.lengthBars, beatsPerBar);
      const snap = snapBeatsForMode(snapModeRef.current, beatsPerBar);
      const rawDeltaBeats = pxToBeat(clientX - drag.startClientX, pixelsPerBeatRef.current);
      const geometricDragMode = isGeometricDragMode(drag.mode) ? drag.mode : null;

      const paintGeometricPreviews = (next: Map<ClipId, MovePreviewEntry>) => {
        if (!geometricDragMode) return;
        const pixelsPerBeat = pixelsPerBeatRef.current;
        const baselines = buildBaselinePreviewMap(drag, next.keys());
        for (const [clipId, entry] of next) {
          const element = clipElementsByIdRef.current.get(clipId);
          const baseline = baselines.get(clipId)?.clip;
          if (!element || !baseline) continue;
          paintGeometricClipPreview(
            element,
            entry.clip,
            baseline,
            pixelsPerBeat,
            geometricDragMode,
          );
        }
      };

      const commitPreview = (next: Map<ClipId, MovePreviewEntry>) => {
        const fingerprint = movePreviewFingerprint(next);
        if (fingerprint === drag.lastPreviewFingerprint) return;
        drag.lastPreviewFingerprint = fingerprint;
        drag.previewByClipId = next;

        if (geometricDragMode) {
          paintGeometricPreviews(next);
          const nextIdKey = previewClipIdKey(next);
          if (nextIdKey !== movePreviewReactIdsRef.current) {
            movePreviewReactIdsRef.current = nextIdKey;
            setMovePreviewByClipId(buildBaselinePreviewMap(drag, next.keys()));
          }
          return;
        }

        setMovePreviewByClipId(next);
      };

      if (isAudioEditMode(drag.mode) && drag.audioSourceClip) {
        const baseline = drag.audioSourceClip;
        const trimOptions = {
          maxBeat,
          snap,
          sourceDurationBeats: drag.sourceDurationBeats,
        };
        let previewClip: AudioClip;

        switch (drag.mode) {
          case "trim-start": {
            const rawNewStart =
              baseline.startBeat + pxToBeat(clientX - drag.startClientX, pixelsPerBeatRef.current);
            previewClip = trimAudioClipStart(baseline, rawNewStart, trimOptions);
            break;
          }
          case "trim-end": {
            const rawNewEnd =
              baseline.startBeat +
              baseline.durationBeats +
              pxToBeat(clientX - drag.startClientX, pixelsPerBeatRef.current);
            previewClip = trimAudioClipEnd(baseline, rawNewEnd, trimOptions);
            break;
          }
          case "fade-in":
            previewClip = setAudioClipFadeIn(
              baseline,
              drag.startFadeInBeats + rawDeltaBeats,
            );
            break;
          case "fade-out":
            previewClip = setAudioClipFadeOut(
              baseline,
              drag.startFadeOutBeats - rawDeltaBeats,
            );
            break;
          default:
            return;
        }

        commitPreview(
          new Map<ClipId, MovePreviewEntry>([
            [drag.clipId, { kind: "audio", clip: previewClip }],
          ]),
        );
        return;
      }

      if (drag.mode === "content-end" && drag.midiSourceClip) {
        const previewClip = resizeMidiClipContent(
          drag.midiSourceClip,
          drag.startDurationBeats + rawDeltaBeats,
          maxBeat,
          snap,
        );
        commitPreview(
          new Map<ClipId, MovePreviewEntry>([
            [drag.clipId, { kind: "midi", clip: previewClip }],
          ]),
        );
        return;
      }

      if (drag.mode === "loop-end" && drag.midiSourceClip) {
        const previewClip = resizeMidiClipLoop(
          drag.midiSourceClip,
          drag.startDurationBeats + rawDeltaBeats,
          maxBeat,
          snap,
        );
        commitPreview(
          new Map<ClipId, MovePreviewEntry>([
            [drag.clipId, { kind: "midi", clip: previewClip }],
          ]),
        );
        return;
      }

      const patches = buildClipGroupMovePatches(
        drag.moveItems,
        rawDeltaBeats,
        maxBeat,
        snap,
      );
      if (!patches) {
        const baseline = new Map<ClipId, MovePreviewEntry>();
        for (const item of drag.moveItems) {
          baseline.set(item.clip.id, {
            kind: item.kind,
            clip: item.clip,
          });
        }
        commitPreview(baseline);
        return;
      }

      const next = new Map<ClipId, MovePreviewEntry>();
      for (const patch of patches) {
        if (patch.type === "replaceMidiClip") {
          next.set(patch.clipId, { kind: "midi", clip: patch.clip });
        } else if (patch.type === "replaceAudioClip") {
          next.set(patch.clipId, { kind: "audio", clip: patch.clip });
        }
      }
      commitPreview(next);
    },
    [beatsPerBar],
  );

  const queueMovePreview = useCallback(
    (drag: ClipDragState, clientX: number, clientY: number) => {
      drag.pendingMoveClient = { clientX, clientY };
      if (drag.movePreviewRafId !== null) return;

      drag.movePreviewRafId = requestAnimationFrame(() => {
        drag.movePreviewRafId = null;
        const pending = drag.pendingMoveClient;
        drag.pendingMoveClient = null;
        if (!pending) return;
        applyMovePreview(drag, pending.clientX, pending.clientY);
      });
    },
    [applyMovePreview],
  );

  const updateMovePreview = useCallback(
    (drag: ClipDragState, clientX: number, clientY: number) => {
      queueMovePreview(drag, clientX, clientY);
    },
    [queueMovePreview],
  );

  const finishClipDrag = useCallback(
    (
      pointerId: number,
      commit: boolean,
      finalClientX?: number,
      finalClientY?: number,
    ) => {
      const drag = clipDragRef.current;
      if (!drag || drag.pointerId !== pointerId) return;

      const handlers = drag.windowHandlers;
      window.removeEventListener("pointermove", handlers.move);
      window.removeEventListener("pointerup", handlers.up);
      window.removeEventListener("pointercancel", handlers.cancel);
      if (drag.movePreviewRafId !== null) {
        cancelAnimationFrame(drag.movePreviewRafId);
        drag.movePreviewRafId = null;
      }

      let commitClientX = drag.lastClientX;

      if (drag.didDrag && drag.canDrag && commit) {
        const flushed = resolveClipDragFlushClient(
          finalClientX,
          finalClientY,
          drag.pendingMoveClient,
          drag.lastClientX,
          drag.startClientY,
        );
        drag.pendingMoveClient = null;
        applyMovePreview(drag, flushed.clientX, flushed.clientY);
        commitClientX = flushed.clientX;
      } else {
        drag.pendingMoveClient = null;
      }

      if (drag.didDrag) {
        suppressLaneClickRef.current = true;
        window.setTimeout(() => {
          suppressLaneClickRef.current = false;
        }, 0);

        if (commit) {
          const currentProject = projectRef.current;
          const maxBeat = projectEndBeat(currentProject.lengthBars, beatsPerBar);
          const snap = snapBeatsForMode(snapModeRef.current, beatsPerBar);
          const deltaXPx = commitClientX - drag.startClientX;
          const rawDelta = pxToBeat(deltaXPx, pixelsPerBeatRef.current);

          if (
            isMidiEdgeEditMode(drag.mode) &&
            drag.midiSourceClip
          ) {
            const preview = drag.previewByClipId.get(drag.clipId)?.clip as MidiClip | undefined;
            if (preview && JSON.stringify(preview) !== JSON.stringify(drag.midiSourceClip)) {
              dispatchRef.current({
                type: "COMMIT_PATCHES",
                patches: [
                  {
                    type: "replaceMidiClip",
                    trackId: drag.trackId,
                    clipId: drag.clipId,
                    clip: preview,
                  },
                ],
              });
            }
          } else if (isAudioEditMode(drag.mode) && drag.audioSourceClip) {
            const preview = drag.previewByClipId.get(drag.clipId)?.clip as AudioClip | undefined;
            if (preview && JSON.stringify(preview) !== JSON.stringify(drag.audioSourceClip)) {
              dispatchRef.current({
                type: "COMMIT_PATCHES",
                patches: [
                  {
                    type: "replaceAudioClip",
                    trackId: drag.trackId,
                    clipId: drag.clipId,
                    clip: preview,
                  },
                ],
              });
            }
          } else if (drag.mode === "move" && drag.moveItems.length > 0) {
            const patches = buildClipGroupMovePatches(
              drag.moveItems,
              rawDelta,
              maxBeat,
              snap,
            );
            if (patches && patches.length > 0) {
              dispatchRef.current({
                type: "COMMIT_PATCHES",
                patches,
              });
            }
          }
        }
      } else {
        setClipSelection(drag.clipId, drag.trackId, drag.additive);
      }

      if (isGeometricDragMode(drag.mode)) {
        const baselines = buildBaselinePreviewMap(drag, drag.previewByClipId.keys());
        const pixelsPerBeat = pixelsPerBeatRef.current;
        const restoreFromPreview = Boolean(drag.didDrag && commit);
        for (const clipId of drag.previewByClipId.keys()) {
          const element = clipElementsByIdRef.current.get(clipId);
          if (!element) continue;
          const widthSource = restoreFromPreview
            ? (drag.previewByClipId.get(clipId)?.clip ?? null)
            : (baselines.get(clipId)?.clip ?? null);
          clearGeometricClipPreview(
            element,
            widthSource,
            pixelsPerBeat,
            drag.mode,
          );
        }
      }

      movePreviewReactIdsRef.current = null;
      clipDragRef.current = null;
      setMovePreviewByClipId(null);
    },
    [beatsPerBar, setClipSelection, applyMovePreview],
  );

  const beginClipDrag = useCallback(
    (
      event: ReactPointerEvent<HTMLElement>,
      track: Track,
      clip: MidiClip | AudioClip,
      mode: ClipDragMode,
      isPreview: boolean,
    ) => {
      if (event.button !== 0) return;
      if (isMidiEdgeEditMode(mode) && track.kind !== "midi") return;
      if (isAudioEditMode(mode) && track.kind !== "audio") return;
      if (clipDragRef.current || marqueeDragRef.current) return;

      setActiveEditingSurface("arrangement");
      event.preventDefault();
      event.stopPropagation();

      const canDrag = !isPreview && !clip.locked;
      if ((isMidiEdgeEditMode(mode) || isAudioEditMode(mode)) && !canDrag) return;

      const currentProject = projectRef.current;
      const moveItems =
        canDrag && mode === "move"
          ? resolveMoveItems(track.id, clip.id, currentProject.selection.clipIds)
          : [];
      if (mode === "move" && canDrag && moveItems.length === 0) return;

      let sourceDurationBeats: number | null = null;
      if (isAudioEditMode(mode) && track.kind === "audio") {
        const cacheStatus = waveformCache.getStatus((clip as AudioClip).assetPath);
        if (cacheStatus.state === "ready") {
          sourceDurationBeats = audioSourceDurationBeats(
            cacheStatus.entry.durationSeconds,
            currentProject.tempo,
          );
        }
      }

      const dragState: ClipDragState = {
        mode,
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        lastClientX: event.clientX,
        didDrag: false,
        canDrag,
        additive: event.shiftKey || event.metaKey || event.ctrlKey,
        trackId: track.id,
        clipId: clip.id,
        startDurationBeats: clip.durationBeats,
        moveItems,
        midiSourceClip: isMidiEdgeEditMode(mode) ? (clip as MidiClip) : null,
        audioSourceClip: isAudioEditMode(mode) ? (clip as AudioClip) : null,
        sourceDurationBeats,
        startFadeInBeats: (clip as AudioClip).fadeInBeats ?? 0,
        startFadeOutBeats: (clip as AudioClip).fadeOutBeats ?? 0,
        previewByClipId: new Map(),
        pendingMoveClient: null,
        movePreviewRafId: null,
        lastPreviewFingerprint: null,
        windowHandlers: {
          move: () => {},
          up: () => {},
          cancel: () => {},
        },
      };

      dragState.windowHandlers = {
        move: (pointerEvent: PointerEvent) => {
          const active = clipDragRef.current;
          if (!active || active.pointerId !== pointerEvent.pointerId || !active.canDrag) return;

          const deltaXPx = pointerEvent.clientX - active.startClientX;
          const deltaYPx = pointerEvent.clientY - active.startClientY;
          if (!active.didDrag && hasExceededDragThreshold(deltaXPx, deltaYPx)) {
            active.didDrag = true;
            if (active.mode === "move" && !currentProject.selection.clipIds.includes(active.clipId)) {
              setClipIdsSelection([active.clipId]);
              active.moveItems = resolveMoveItems(active.trackId, active.clipId, [active.clipId]);
            }
          }
          if (!active.didDrag) return;

          pointerEvent.preventDefault();
          updateMovePreview(active, pointerEvent.clientX, pointerEvent.clientY);
        },
        up: (pointerEvent: PointerEvent) => {
          finishClipDrag(
            pointerEvent.pointerId,
            true,
            pointerEvent.clientX,
            pointerEvent.clientY,
          );
        },
        cancel: (pointerEvent: PointerEvent) => {
          finishClipDrag(pointerEvent.pointerId, false);
        },
      };

      clipDragRef.current = dragState;
      event.currentTarget.setPointerCapture(event.pointerId);
      window.addEventListener("pointermove", dragState.windowHandlers.move, { passive: false });
      window.addEventListener("pointerup", dragState.windowHandlers.up);
      window.addEventListener("pointercancel", dragState.windowHandlers.cancel);
    },
    [finishClipDrag, resolveMoveItems, setClipIdsSelection, updateMovePreview],
  );

  const applyMarqueeAtClientPoint = useCallback(
    (clientX: number, clientY: number) => {
      const marquee = marqueeDragRef.current;
      const area = clipAreaRef.current;
      if (!marquee || !area) return;

      const rect = area.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const startX = marquee.startClientX - rect.left;
      const startY = marquee.startClientY - rect.top;

      const nextRect = normalizeMarqueeRect(startX, startY, x, y, {
        width: rect.width,
        height: rect.height,
      });

      const startBeat = pxToBeat(
        Math.min(startX, x),
        pixelsPerBeatRef.current,
      );
      const endBeat = pxToBeat(
        Math.max(startX, x),
        pixelsPerBeatRef.current,
      );
      const startTrackIndex = Math.floor(Math.min(startY, y) / trackRowHeightRef.current);
      const endTrackIndex = Math.floor(Math.max(startY, y) / trackRowHeightRef.current);

      const hits = getClipsInMarquee(
        clipGroupItems,
        normalizeBeatInterval(startBeat, endBeat),
        normalizeTrackIndexInterval(startTrackIndex, endTrackIndex),
      )
        .filter(
          (item) =>
            !isPreviewOnlyClip(storeRef.current, item.trackId, item.clip.id),
        )
        .map((item) => item.clip.id);

      const previewIds = applyMarqueeClipSelection(
        marquee.preSelection,
        hits,
        marquee.additive,
      );

      marquee.previewClipIds = previewIds;
      setMarqueeRect(nextRect);
      setMarqueePreviewClipIds(previewIds);
    },
    [clipGroupItems],
  );

  const finishMarqueeDrag = useCallback(
    (pointerId: number, commit: boolean) => {
      const marquee = marqueeDragRef.current;
      if (!marquee || marquee.pointerId !== pointerId) return;

      if (marquee.rafId !== null) {
        window.cancelAnimationFrame(marquee.rafId);
      }

      const handlers = marquee.windowHandlers;
      window.removeEventListener("pointermove", handlers.move);
      window.removeEventListener("pointerup", handlers.up);
      window.removeEventListener("pointercancel", handlers.cancel);

      if (marquee.pendingClient) {
        applyMarqueeAtClientPoint(
          marquee.pendingClient.clientX,
          marquee.pendingClient.clientY,
        );
      }

      if (marquee.didMarquee) {
        suppressLaneClickRef.current = true;
        window.setTimeout(() => {
          suppressLaneClickRef.current = false;
        }, 0);
        if (commit) {
          setClipIdsSelection(marquee.previewClipIds);
        }
      }

      marqueeDragRef.current = null;
      setMarqueeRect(null);
      setMarqueePreviewClipIds(null);
    },
    [applyMarqueeAtClientPoint, setClipIdsSelection],
  );

  const resolveTrackIndexFromClientY = useCallback((clientY: number): number | null => {
    const area = clipAreaRef.current;
    if (!area) return null;
    const rect = area.getBoundingClientRect();
    const y = clientY - rect.top;
    if (y < 0) return null;
    const index = Math.floor(y / trackRowHeightRef.current);
    if (index < 0 || index >= projectRef.current.tracks.length) return null;
    return index;
  }, []);

  const handleRowPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>, trackIndex: number, trackId: TrackId) => {
      if (event.button !== 0 || clipDragRef.current || marqueeDragRef.current) return;
      if (event.target !== event.currentTarget) return;

      setActiveEditingSurface("arrangement");

      const marqueeState: MarqueeDragState = {
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        startBeat: pxToBeat(
          pointerXToContentPx(event.clientX, event.currentTarget.getBoundingClientRect().left),
          pixelsPerBeatRef.current,
        ),
        startTrackIndex: trackIndex,
        didMarquee: false,
        additive: event.shiftKey || event.metaKey || event.ctrlKey,
        preSelection: projectRef.current.selection.clipIds,
        previewClipIds: [...projectRef.current.selection.clipIds],
        pendingClient: null,
        rafId: null,
        windowHandlers: {
          move: () => {},
          up: () => {},
          cancel: () => {},
        },
      };

      marqueeState.windowHandlers = {
        move: (pointerEvent: PointerEvent) => {
          const active = marqueeDragRef.current;
          if (!active || active.pointerId !== pointerEvent.pointerId) return;

          const deltaXPx = pointerEvent.clientX - active.startClientX;
          const deltaYPx = pointerEvent.clientY - active.startClientY;
          if (!active.didMarquee && hasExceededDragThreshold(deltaXPx, deltaYPx)) {
            active.didMarquee = true;
          }
          if (!active.didMarquee) return;

          active.pendingClient = {
            clientX: pointerEvent.clientX,
            clientY: pointerEvent.clientY,
          };
          if (active.rafId !== null) return;

          active.rafId = window.requestAnimationFrame(() => {
            const current = marqueeDragRef.current;
            if (!current) return;
            current.rafId = null;
            if (!current.pendingClient) return;
            const pending = current.pendingClient;
            current.pendingClient = null;
            applyMarqueeAtClientPoint(pending.clientX, pending.clientY);
          });
        },
        up: (pointerEvent: PointerEvent) => {
          const active = marqueeDragRef.current;
          if (!active || active.pointerId !== pointerEvent.pointerId) return;

          if (!active.didMarquee && !suppressLaneClickRef.current) {
            handleLaneClick(active.startBeat, trackId);
          }
          finishMarqueeDrag(pointerEvent.pointerId, active.didMarquee);
        },
        cancel: (pointerEvent: PointerEvent) => {
          finishMarqueeDrag(pointerEvent.pointerId, false);
        },
      };

      marqueeDragRef.current = marqueeState;
      event.currentTarget.setPointerCapture(event.pointerId);
      window.addEventListener("pointermove", marqueeState.windowHandlers.move);
      window.addEventListener("pointerup", marqueeState.windowHandlers.up);
      window.addEventListener("pointercancel", marqueeState.windowHandlers.cancel);
    },
    [applyMarqueeAtClientPoint, finishMarqueeDrag, handleLaneClick],
  );

  const handleSpacerPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.target !== event.currentTarget) return;
      const trackIndex = resolveTrackIndexFromClientY(event.clientY);
      if (trackIndex === null) return;
      const track = projectRef.current.tracks[trackIndex];
      if (!track) return;
      handleRowPointerDown(event, trackIndex, track.id);
    },
    [handleRowPointerDown, resolveTrackIndexFromClientY],
  );

  const handleSpacerContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      if (event.target !== event.currentTarget) return;
      const trackIndex = resolveTrackIndexFromClientY(event.clientY);
      if (trackIndex === null) return;
      const track = projectRef.current.tracks[trackIndex];
      if (!track) return;
      openLaneContextMenu(event, trackIndex, track.id);
    },
    [openLaneContextMenu, resolveTrackIndexFromClientY],
  );

  const resolveDisplayClip = useCallback(
    (clip: MidiClip | AudioClip): MidiClip | AudioClip => {
      const preview = movePreviewByClipId?.get(clip.id);
      return preview?.clip ?? clip;
    },
    [movePreviewByClipId],
  );

  const handleClipDoubleClick = useCallback(
    (track: Track, clip: MidiClip | AudioClip) => {
      setClipSelection(clip.id, track.id, false);
      onClipOpen?.();
    },
    [onClipOpen, setClipSelection],
  );

  const handleAudioControlKeyDown = useCallback(
    (
      track: Track,
      clip: AudioClip,
      kind: AudioClipControlKind,
      event: ReactKeyboardEvent<HTMLElement>,
    ) => {
      if (clip.locked || isPreviewOnlyClip(storeRef.current, track.id, clip.id)) {
        return;
      }

      const input = parseAudioClipControlKeyboard(
        event.key,
        event.shiftKey,
        kind,
      );
      if (!input) return;

      const currentProject = projectRef.current;
      const maxBeat = projectEndBeat(currentProject.lengthBars, beatsPerBar);
      const snap = snapBeatsForMode(snapModeRef.current, beatsPerBar);
      let sourceDurationBeats: number | null = null;
      const cacheStatus = waveformCache.getStatus(clip.assetPath);
      if (cacheStatus.state === "ready") {
        sourceDurationBeats = audioSourceDurationBeats(
          cacheStatus.entry.durationSeconds,
          currentProject.tempo,
        );
      }

      const options: AudioClipTrimOptions = {
        maxBeat,
        snap,
        sourceDurationBeats,
      };
      const next = applyAudioClipControlKeyboard(kind, clip, input, options);
      if (!next || Object.is(next, clip)) return;

      dispatchRef.current({
        type: "COMMIT_PATCHES",
        patches: [
          {
            type: "replaceAudioClip",
            trackId: track.id,
            clipId: clip.id,
            clip: next,
          },
        ],
      });
    },
    [beatsPerBar],
  );

  const projectMaxBeat = projectEndBeat(project.lengthBars, beatsPerBar);
  const audioSnap = snapBeatsForMode(snapMode, beatsPerBar);
  const waveformCacheNamespace = waveformCache.getNamespace();

  const clipElementCallbacksRef = useRef(
    new Map<ClipId, (element: HTMLElement | null) => void>(),
  );

  const bindClipElement = useCallback((clipId: ClipId) => {
    let callback = clipElementCallbacksRef.current.get(clipId);
    if (!callback) {
      callback = (element: HTMLElement | null) => {
        if (element) {
          clipElementsByIdRef.current.set(clipId, element);
        } else {
          clipElementsByIdRef.current.delete(clipId);
        }
      };
      clipElementCallbacksRef.current.set(clipId, callback);
    }
    return callback;
  }, []);

  const beginClipDragRef = useRef(beginClipDrag);
  beginClipDragRef.current = beginClipDrag;
  const handleClipDoubleClickRef = useRef(handleClipDoubleClick);
  handleClipDoubleClickRef.current = handleClipDoubleClick;
  const handleAudioControlKeyDownRef = useRef(handleAudioControlKeyDown);
  handleAudioControlKeyDownRef.current = handleAudioControlKeyDown;
  const setClipSelectionRef = useRef(setClipSelection);
  setClipSelectionRef.current = setClipSelection;

  const handleClipPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    const action = event.currentTarget.dataset.clipAction;
    if (!action || !isClipDragMode(action)) return;
    if (action !== "move") {
      event.stopPropagation();
    }

    const resolved = resolveClipFromElement(event.currentTarget, projectRef.current.tracks);
    if (!resolved) return;

    const isPreview = isPreviewOnlyClip(
      storeRef.current,
      resolved.track.id,
      resolved.clip.id,
    );
    beginClipDragRef.current(event, resolved.track, resolved.clip, action, isPreview);
  }, []);

  const handleClipDoubleClickEvent = useCallback((event: ReactMouseEvent<HTMLElement>) => {
    event.stopPropagation();
    event.preventDefault();

    const resolved = resolveClipFromElement(event.currentTarget, projectRef.current.tracks);
    if (!resolved) return;
    handleClipDoubleClickRef.current(resolved.track, resolved.clip);
  }, []);

  const handleClipKeyDown = useCallback((event: ReactKeyboardEvent<HTMLElement>) => {
    const action = event.currentTarget.dataset.clipAction;
    if (action && isAudioClipControlKind(action)) {
      const input = parseAudioClipControlKeyboard(event.key, event.shiftKey, action);
      if (!input) return;
      event.preventDefault();
      event.stopPropagation();

      const resolved = resolveClipFromElement(event.currentTarget, projectRef.current.tracks);
      if (!resolved || resolved.track.kind !== "audio") return;
      handleAudioControlKeyDownRef.current(
        resolved.track,
        resolved.clip as AudioClip,
        action,
        event,
      );
      return;
    }

    if (event.target !== event.currentTarget) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();

    const resolved = resolveClipFromElement(event.currentTarget, projectRef.current.tracks);
    if (!resolved) return;
    setClipSelectionRef.current(
      resolved.clip.id,
      resolved.track.id,
      event.shiftKey || event.metaKey || event.ctrlKey,
    );
  }, []);

  return (
    <div
      ref={clipAreaRef}
      className="editor-clip-area"
      style={{
        width: `calc(${totalWidth}px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1))`,
        background: gridBackground,
      }}
      data-marquee-active={marqueeRect ? "true" : "false"}
    >
      {project.tracks.length === 0 && (
        <div className="editor-arrangement-empty" role="status">
          <strong>Start with a track</strong>
          <span>Add a MIDI track, import MIDI, or drop an audio file into the arrangement.</span>
        </div>
      )}
      {viewport.topSpacerHeight > 0 && (
        <div
          key="track-spacer-top"
          className="editor-clip-row-spacer"
          style={{ height: viewport.topSpacerHeight }}
          data-track-spacer="top"
          data-track-index={Math.max(0, viewport.trackIndexRange.startIndex - 1)}
          aria-hidden
          onPointerDown={handleSpacerPointerDown}
          onContextMenu={handleSpacerContextMenu}
        />
      )}
      {project.tracks
        .slice(viewport.trackIndexRange.startIndex, viewport.trackIndexRange.endIndex)
        .map((track, sliceIndex) => {
          const trackIndex = viewport.trackIndexRange.startIndex + sliceIndex;
          const isAudible = isTrackAudible(track, project.tracks);
          const visibleClips = filterClipsInViewport(
            track.clips as readonly (MidiClip | AudioClip)[],
            viewport.beatRange,
            alwaysKeepClipIds,
          );
          const draftRange =
            track.kind === "audio" &&
            audioGenerationDraft?.trackId === track.id
              ? audioGenerationDraft.barRange
              : null;

          return (
            <div
              key={track.id}
              className={`editor-clip-row${isAudible ? "" : " is-inaudible"}`}
              style={{ height: trackRowHeight }}
              data-audible={isAudible ? "true" : "false"}
              onPointerDown={(event) => handleRowPointerDown(event, trackIndex, track.id)}
              onContextMenu={(event) => openLaneContextMenu(event, trackIndex, track.id)}
              role="row"
              data-track-id={track.id}
              data-track-index={trackIndex}
            >
              {draftRange && (
                <div
                  className="editor-audio-generation-draft"
                  style={{
                    left: beatToPx(
                      draftRange.startBar * beatsPerBar,
                      pixelsPerBeat,
                    ),
                    width: beatToPx(
                      (draftRange.endBar - draftRange.startBar) * beatsPerBar,
                      pixelsPerBeat,
                    ),
                  }}
                  aria-label={`AI audio generation range, bars ${draftRange.startBar + 1} through ${draftRange.endBar}`}
                >
                  <span className="editor-audio-generation-draft-label">
                    <span aria-hidden>✦</span>
                    AI draft · {draftRange.endBar - draftRange.startBar} bars
                  </span>
                  <button
                    type="button"
                    className="editor-audio-generation-draft-handle is-start"
                    aria-label="Resize AI audio range start"
                    disabled={!onAudioGenerationDraftRangeChange}
                    onPointerDown={(event) =>
                      beginAudioGenerationDraftDrag(event, "start")
                    }
                    onKeyDown={(event) =>
                      handleAudioGenerationDraftHandleKeyDown(event, "start")
                    }
                  />
                  <button
                    type="button"
                    className="editor-audio-generation-draft-handle is-end"
                    aria-label="Resize AI audio range end"
                    disabled={!onAudioGenerationDraftRangeChange}
                    onPointerDown={(event) =>
                      beginAudioGenerationDraftDrag(event, "end")
                    }
                    onKeyDown={(event) =>
                      handleAudioGenerationDraftHandleKeyDown(event, "end")
                    }
                  />
                </div>
              )}
              {visibleClips.map((clip) => {
                const isPreview = isPreviewOnlyClip(store, track.id, clip.id);
                const displayClip = resolveDisplayClip(clip);
                const isSelected = selectedClipIdSet.has(clip.id);
                let clipSourceDurationBeats: number | null = null;
                if (track.kind === "audio" && isSelected && !isPreview && !clip.locked) {
                  const audioClip = clip as AudioClip;
                  const cacheStatus = waveformCache.getStatus(audioClip.assetPath);
                  if (cacheStatus.state === "ready") {
                    clipSourceDurationBeats = audioSourceDurationBeats(
                      cacheStatus.entry.durationSeconds,
                      project.tempo,
                    );
                  }
                }

                return (
                  <ClipBlock
                    key={clip.id}
                    clip={displayClip}
                    track={track}
                    isSelected={isSelected}
                    isDragging={movePreviewByClipId?.has(clip.id) ?? false}
                    isPreview={isPreview}
                    isLocked={clip.locked}
                    trackRowHeight={trackRowHeight}
                    pixelsPerBeat={pixelsPerBeat}
                    tempoBpm={project.tempo}
                    cacheNamespace={waveformCacheNamespace}
                    projectMaxBeat={projectMaxBeat}
                    audioSnap={audioSnap}
                    audioSourceDurationBeats={clipSourceDurationBeats}
                    onClipElement={bindClipElement(clip.id)}
                    onClipPointerDown={handleClipPointerDown}
                    onClipDoubleClick={handleClipDoubleClickEvent}
                    onClipKeyDown={handleClipKeyDown}
                  />
                );
              })}
            </div>
          );
        })}
      {viewport.bottomSpacerHeight > 0 && (
        <div
          key="track-spacer-bottom"
          className="editor-clip-row-spacer"
          style={{ height: viewport.bottomSpacerHeight }}
          data-track-spacer="bottom"
          data-track-index={viewport.trackIndexRange.endIndex}
          aria-hidden
          onPointerDown={handleSpacerPointerDown}
          onContextMenu={handleSpacerContextMenu}
        />
      )}
      {laneMenu && (
        <div
          className="editor-section-menu editor-lane-menu"
          style={{ left: laneMenu.x, top: laneMenu.y }}
          role="menu"
          aria-label="Lane actions"
          onPointerDown={(event) => event.stopPropagation()}
          onContextMenu={(event) => event.preventDefault()}
        >
          {(() => {
            const track = project.tracks[laneMenu.trackIndex];
            if (!track || track.id !== laneMenu.trackId) return null;
            const canPasteHere = commands.canPasteAt(laneMenu.beat, laneMenu.trackIndex);

            return (
              <>
                {track.kind === "midi" && (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        commands.createEmptyMidiRegion(laneMenu.trackId, laneMenu.beat);
                        setLaneMenu(null);
                      }}
                    >
                      <span>Create MIDI Region</span>
                    </button>
                    <div className="editor-menu-separator" role="separator" />
                  </>
                )}
                {track.kind === "audio" && onGenerateAudioHere && (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const barRange = resolveAudioGenerationBarRange({
                          clickedBeat: laneMenu.beat,
                          beatsPerBar,
                          projectLengthBars: project.lengthBars,
                          selectedRange: project.selection.barRange,
                        });
                        setSelectionBarRange(barRange, {
                          trackIds: [laneMenu.trackId],
                          clipIds: [],
                          noteIds: [],
                        });
                        onGenerateAudioHere({
                          trackId: laneMenu.trackId,
                          barRange,
                        });
                        setLaneMenu(null);
                      }}
                    >
                      <span>Generate audio here…</span>
                    </button>
                    <div className="editor-menu-separator" role="separator" />
                  </>
                )}
                <button
                  type="button"
                  role="menuitem"
                  disabled={!canPasteHere}
                  onClick={() => {
                    if (commands.pasteAt(laneMenu.beat, laneMenu.trackIndex)) {
                      setLaneMenu(null);
                    }
                  }}
                >
                  <span>Paste</span>
                  <span className="editor-menu-shortcut">⌘V</span>
                </button>
                <div className="editor-menu-separator" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    selectAllClipsOnTrack(laneMenu.trackId);
                    setLaneMenu(null);
                  }}
                >
                  <span>Select All</span>
                  <span className="editor-menu-shortcut">⌘A</span>
                </button>
              </>
            );
          })()}
        </div>
      )}
      {marqueeRect && (
        <div
          className="editor-clip-marquee"
          style={{
            left: marqueeRect.left,
            top: marqueeRect.top,
            width: marqueeRect.width,
            height: marqueeRect.height,
          }}
          aria-hidden
          data-testid="clip-marquee"
        />
      )}
      <ClipLanePlayhead pixelsPerBeat={pixelsPerBeat} />
      <span className="sr-only" aria-live="polite">
        {displaySelectedClipIds.length} clip
        {displaySelectedClipIds.length === 1 ? "" : "s"} selected
      </span>
    </div>
  );
}
