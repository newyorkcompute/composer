"use client";

import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useArrangementSession } from "@/hooks/useArrangementSession";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import { usePlaybackBeat } from "@/hooks/usePlaybackBeat";
import { useProjectStore } from "@/hooks/useProjectStore";
import {
  buildClipGroupMovePatches,
  getClipsInMarquee,
  midiClipMiniNoteRects,
  movePreviewFingerprint,
  normalizeBeatInterval,
  normalizeTrackIndexInterval,
  projectEndBeat,
  resizeMidiClipLoop,
  snapBeatsForMode,
  type ClipGroupItem,
} from "@/lib/editor/clip-edit";
import {
  focusClipById,
  setActiveEditingSurface,
} from "@/lib/editor/active-editing-surface";
import { hasExceededDragThreshold } from "@/lib/editor/piano-roll-note-edit";
import {
  beatToPx,
  barToPx,
  barGridBackground,
  pointerXToContentPx,
  pxToBeat,
} from "@/lib/editor/zoom";
import { isMidiClipLooping, isPreviewOnlyClip, normalizeMidiClipLoop } from "@/lib/project";
import type { AudioClip, ClipId, MidiClip, Selection, Track, TrackId } from "@/lib/project";
import { CLIP_COLORS } from "./constants";

type ClipDragMode = "move" | "loop-end";

type MovePreviewEntry = {
  kind: "midi" | "audio";
  clip: MidiClip | AudioClip;
};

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
  loopSourceClip: MidiClip | null;
  previewByClipId: Map<ClipId, MovePreviewEntry>;
  pendingMoveClientX: number | null;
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

function ClipLanePlayhead({ pixelsPerBeat }: { pixelsPerBeat: number }) {
  const currentBeat = usePlaybackBeat();

  return (
    <div
      className="editor-playhead"
      style={{ left: beatToPx(currentBeat, pixelsPerBeat) }}
      aria-hidden
    />
  );
}

function ClipBlock({
  clip,
  track,
  colorIndex,
  isSelected,
  isPreview,
  isLocked,
  trackRowHeight,
  pixelsPerBeat,
  onOpen,
  onPointerDown,
  onLoopPointerDown,
  onKeyboardSelect,
}: {
  clip: MidiClip | AudioClip;
  track: Track;
  colorIndex: number;
  isSelected: boolean;
  isPreview: boolean;
  isLocked: boolean;
  trackRowHeight: number;
  pixelsPerBeat: number;
  onOpen?: () => void;
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onLoopPointerDown?: (event: ReactPointerEvent<HTMLElement>) => void;
  onKeyboardSelect: (additive: boolean) => void;
}) {
  const left = beatToPx(clip.startBeat, pixelsPerBeat);
  const width = beatToPx(clip.durationBeats, pixelsPerBeat);
  const isMidi = track.kind === "midi";
  const midiClip = isMidi ? (clip as MidiClip) : null;
  const noteRects = midiClip ? midiClipMiniNoteRects(midiClip) : [];
  const loop = midiClip ? normalizeMidiClipLoop(midiClip) : null;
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

  return (
    <div
      role="button"
      tabIndex={0}
      className={`editor-clip ${isSelected ? "is-selected" : ""} ${isPreview ? "is-preview" : ""} ${isLocked ? "is-locked" : ""}`}
      data-clip-id={clip.id}
      data-track-id={track.id}
      data-clip-kind={track.kind}
      data-selected={isSelected ? "true" : "false"}
      data-preview={isPreview ? "true" : "false"}
      data-locked={isLocked ? "true" : "false"}
      style={{
        left,
        width: Math.max(width, 24),
        backgroundColor: CLIP_COLORS[colorIndex % CLIP_COLORS.length],
      }}
      onPointerDown={onPointerDown}
      onDoubleClick={(event) => {
        event.stopPropagation();
        event.preventDefault();
        onOpen?.();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        onKeyboardSelect(event.shiftKey || event.metaKey || event.ctrlKey);
      }}
      aria-pressed={isSelected}
      aria-readonly={isLocked || isPreview ? true : undefined}
      aria-label={`${clip.name} on ${track.name}${isLocked ? ", locked" : ""}${isPreview ? ", preview" : ""}`}
    >
      {noteRects.length > 0 && (
        <svg className="editor-clip-notes" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          {noteRects.map((rect) => (
            <rect
              key={rect.id}
              className={rect.isRepeat ? "is-repeat" : undefined}
              x={rect.leftPercent}
              y={rect.topPercent}
              width={rect.widthPercent}
              height={rect.heightPercent}
              rx="1.5"
            />
          ))}
        </svg>
      )}
      {loopSeparators.map((beat) => (
        <span
          key={beat}
          className="editor-clip-loop-separator"
          style={{ left: `${(beat / clip.durationBeats) * 100}%` }}
          aria-hidden
        />
      ))}
      <span className="editor-clip-label">{clip.name}</span>
      {midiClip && !isPreview && !isLocked && (
        <span
          className="editor-clip-loop-handle"
          style={{ minHeight: Math.max(12, trackRowHeight - 18) }}
          onPointerDown={(event) => {
            event.stopPropagation();
            onLoopPointerDown?.(event);
          }}
          aria-hidden
        />
      )}
    </div>
  );
}

export function ClipLane({ onMidiClipOpen }: { onMidiClipOpen?: () => void }) {
  const { project, store, dispatch } = useProjectStore();
  const { snapMode } = useArrangementSession();
  const { pixelsPerBeat, trackRowHeight } = useArrangementZoom();
  const { beatsPerBar } = project.timeSignature;
  const totalWidth = barToPx(project.lengthBars, beatsPerBar, pixelsPerBeat);
  const gridBackground = barGridBackground(beatsPerBar, pixelsPerBeat);

  const clipAreaRef = useRef<HTMLDivElement>(null);
  const clipDragRef = useRef<ClipDragState | null>(null);
  const marqueeDragRef = useRef<MarqueeDragState | null>(null);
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

  const clipGroupItems = useMemo(
    () => buildClipGroupItems(project.tracks),
    [project.tracks],
  );

  const selectedClipIds = project.selection.clipIds;
  const displaySelectedClipIds = marqueePreviewClipIds ?? selectedClipIds;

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
      dispatchRef.current({
        type: "SET_SELECTION",
        selection: {
          ...projectRef.current.selection,
          trackIds: [trackId],
          clipIds: [],
          noteIds: [],
          barRange: { startBar: bar, endBar: bar + 4 },
        },
      });
    },
    [beatsPerBar],
  );

  const finishClipDrag = useCallback(
    (pointerId: number, commit: boolean) => {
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

      if (drag.didDrag) {
        suppressLaneClickRef.current = true;
        window.setTimeout(() => {
          suppressLaneClickRef.current = false;
        }, 0);

        if (commit) {
          const currentProject = projectRef.current;
          const maxBeat = projectEndBeat(currentProject.lengthBars, beatsPerBar);
          const snap = snapBeatsForMode(snapModeRef.current, beatsPerBar);
          const deltaXPx = drag.lastClientX - drag.startClientX;
          const rawDelta = pxToBeat(deltaXPx, pixelsPerBeatRef.current);

          if (drag.mode === "loop-end" && drag.loopSourceClip) {
            const preview = drag.previewByClipId.get(drag.clipId)?.clip as MidiClip | undefined;
            if (preview && JSON.stringify(preview) !== JSON.stringify(drag.loopSourceClip)) {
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

      clipDragRef.current = null;
      setMovePreviewByClipId(null);
    },
    [beatsPerBar, setClipSelection],
  );

  const applyMovePreview = useCallback(
    (drag: ClipDragState, clientX: number) => {
      drag.lastClientX = clientX;
      const currentProject = projectRef.current;
      const maxBeat = projectEndBeat(currentProject.lengthBars, beatsPerBar);
      const snap = snapBeatsForMode(snapModeRef.current, beatsPerBar);
      const rawDeltaBeats = pxToBeat(clientX - drag.startClientX, pixelsPerBeatRef.current);

      const commitPreview = (next: Map<ClipId, MovePreviewEntry>) => {
        const fingerprint = movePreviewFingerprint(next);
        if (fingerprint === drag.lastPreviewFingerprint) return;
        drag.lastPreviewFingerprint = fingerprint;
        drag.previewByClipId = next;
        setMovePreviewByClipId(next);
      };

      if (drag.mode === "loop-end" && drag.loopSourceClip) {
        const previewClip = resizeMidiClipLoop(
          drag.loopSourceClip,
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
    (drag: ClipDragState, clientX: number) => {
      drag.pendingMoveClientX = clientX;
      if (drag.movePreviewRafId !== null) return;

      drag.movePreviewRafId = requestAnimationFrame(() => {
        drag.movePreviewRafId = null;
        const pendingClientX = drag.pendingMoveClientX;
        drag.pendingMoveClientX = null;
        if (pendingClientX === null) return;
        applyMovePreview(drag, pendingClientX);
      });
    },
    [applyMovePreview],
  );

  const updateMovePreview = useCallback(
    (drag: ClipDragState, clientX: number) => {
      queueMovePreview(drag, clientX);
    },
    [queueMovePreview],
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
      if (mode === "loop-end" && track.kind !== "midi") return;
      if (clipDragRef.current || marqueeDragRef.current) return;

      setActiveEditingSurface("arrangement");
      event.preventDefault();
      event.stopPropagation();

      const canDrag = !isPreview && !clip.locked;
      if (mode === "loop-end" && !canDrag) return;

      const currentProject = projectRef.current;
      const moveItems =
        canDrag && mode === "move"
          ? resolveMoveItems(track.id, clip.id, currentProject.selection.clipIds)
          : [];
      if (mode === "move" && canDrag && moveItems.length === 0) return;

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
        loopSourceClip: mode === "loop-end" ? (clip as MidiClip) : null,
        previewByClipId: new Map(),
        pendingMoveClientX: null,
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
          updateMovePreview(active, pointerEvent.clientX);
        },
        up: (pointerEvent: PointerEvent) => {
          finishClipDrag(pointerEvent.pointerId, true);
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

  const resolveDisplayClip = useCallback(
    (clip: MidiClip | AudioClip): MidiClip | AudioClip => {
      const preview = movePreviewByClipId?.get(clip.id);
      return preview?.clip ?? clip;
    },
    [movePreviewByClipId],
  );

  const handleMidiDoubleClick = useCallback(
    (track: Track, clip: MidiClip) => {
      setClipSelection(clip.id, track.id, false);
      onMidiClipOpen?.();
    },
    [onMidiClipOpen, setClipSelection],
  );

  return (
    <div
      ref={clipAreaRef}
      className="editor-clip-area"
      style={{ width: totalWidth }}
      data-marquee-active={marqueeRect ? "true" : "false"}
    >
      {project.tracks.map((track, trackIndex) => (
        <div
          key={track.id}
          className="editor-clip-row"
          style={{ height: trackRowHeight, background: gridBackground }}
          onPointerDown={(event) => handleRowPointerDown(event, trackIndex, track.id)}
          role="row"
          data-track-id={track.id}
          data-track-index={trackIndex}
        >
          {track.clips.map((clip, clipIndex) => {
            const isPreview = isPreviewOnlyClip(store, track.id, clip.id);
            const displayClip = resolveDisplayClip(clip);
            const isSelected = displaySelectedClipIds.includes(clip.id);

            return (
              <ClipBlock
                key={clip.id}
                clip={displayClip}
                track={track}
                colorIndex={trackIndex + clipIndex}
                isSelected={isSelected}
                isPreview={isPreview}
                isLocked={clip.locked}
                trackRowHeight={trackRowHeight}
                pixelsPerBeat={pixelsPerBeat}
                onOpen={
                  track.kind === "midi"
                    ? () => handleMidiDoubleClick(track, clip as MidiClip)
                    : undefined
                }
                onPointerDown={(event) =>
                  beginClipDrag(event, track, clip, "move", isPreview)
                }
                onKeyboardSelect={(additive) =>
                  setClipSelection(clip.id, track.id, additive)
                }
                onLoopPointerDown={
                  track.kind === "midi"
                    ? (event) => beginClipDrag(event, track, clip, "loop-end", isPreview)
                    : undefined
                }
              />
            );
          })}
        </div>
      ))}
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
