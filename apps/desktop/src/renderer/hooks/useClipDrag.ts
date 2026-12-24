"use client";

import { findAudioClipById } from "@/lib/music/inpaint-source-stale";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { movePreviewFingerprint } from "@/lib/editor/move-preview-fingerprint";
import {
  projectEndBeat,
  resizeMidiClipContent,
  resizeMidiClipLoop,
  snapBeatsForMode,
  type ClipGroupItem,
  type SnapMode,
} from "@composer/song/clip-edit";
import {
  buildClipGroupArrangementMove,
  destinationTracksFromProject,
  previewMapFromClipGroupItems,
  resolveClipGroupTrackOffset,
} from "@/lib/editor/clip-track-move";
import {
  audioSourceDurationBeats,
  resizeAudioClipLoop,
  setAudioClipFadeIn,
  setAudioClipFadeOut,
  trimAudioClipEnd,
  trimAudioClipStart,
} from "@/lib/editor/audio-clip-edit";
import {
  applyActiveClipDragCursor,
  clearActiveClipDragCursor,
} from "@/lib/editor/clip-cursors";
import { waveformCache } from "@/lib/audio/waveform-cache";
import { resolveClipDragFlushClient } from "@/lib/editor/clip-drag-flush";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import { hasExceededDragThreshold } from "@/lib/editor/piano-roll-note-edit";
import { pxToBeat } from "@/lib/editor/zoom";
import type {
  AudioClip,
  ClipId,
  MidiClip,
  Project,
  StoreAction,
  Track,
  TrackId,
} from "@composer/song";
import {
  buildBaselinePreviewMap,
  clearGeometricClipPreview,
  isGeometricDragMode,
  previewClipIdKey,
  type MovePreviewEntry,
} from "@/lib/editor/clip-geometric-preview";
import {
  clearAudioClipPreview,
  paintAudioClipPreview,
  type AudioClipDragMode,
} from "@/lib/editor/clip-audio-preview";
import {
  isAudioEditMode,
  isMidiEdgeEditMode,
  type ClipDragMode,
} from "@/lib/editor/clip-lane-selection";
import { bindWindowPointerListeners } from "@/lib/editor/window-pointer-session";
import {
  beginArrangementPointerDrag,
  endArrangementPointerDrag,
} from "@/lib/editor/arrangement-pointer-drag-guard";

type ClipDragState = {
  mode: ClipDragMode;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  lastClientX: number;
  lastClientY: number;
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
  unbindWindowListeners: (() => void) | null;
};

export type UseClipDragOptions = {
  clipDragRef: RefObject<unknown | null>;
  marqueeDragRef: RefObject<unknown | null>;
  suppressLaneClickRef: RefObject<boolean>;
  projectRef: RefObject<Project>;
  dispatchRef: RefObject<(action: StoreAction) => void>;
  pixelsPerBeatRef: RefObject<number>;
  snapModeRef: RefObject<SnapMode>;
  beatsPerBar: number;
  resolveMoveItems: (
    trackId: TrackId,
    clipId: ClipId,
    selectedIds: readonly ClipId[],
  ) => ClipGroupItem[];
  resolveTrackIndexFromClientY: (clientY: number) => number | null;
  setClipSelection: (clipId: ClipId, trackId: TrackId, additive: boolean) => void;
  setClipIdsSelection: (clipIds: readonly ClipId[]) => void;
};

export function useClipDrag({
  clipDragRef,
  marqueeDragRef,
  suppressLaneClickRef,
  projectRef,
  dispatchRef,
  pixelsPerBeatRef,
  snapModeRef,
  beatsPerBar,
  resolveMoveItems,
  resolveTrackIndexFromClientY,
  setClipSelection,
  setClipIdsSelection,
}: UseClipDragOptions) {
  const clipDragRefTyped = clipDragRef as RefObject<ClipDragState | null>;
  const clipElementsByIdRef = useRef(new Map<ClipId, HTMLElement>());
  const movePreviewReactIdsRef = useRef<string | null>(null);
  const [movePreviewByClipId, setMovePreviewByClipId] = useState<Map<
    ClipId,
    MovePreviewEntry
  > | null>(null);

  const applyMovePreview = useCallback(
    (drag: ClipDragState, clientX: number, clientY: number) => {
      drag.lastClientX = clientX;
      drag.lastClientY = clientY;
      const currentProject = projectRef.current;
      const maxBeat = projectEndBeat(currentProject.lengthBars, beatsPerBar);
      const snap = snapBeatsForMode(snapModeRef.current, beatsPerBar);
      const rawDeltaBeats = pxToBeat(clientX - drag.startClientX, pixelsPerBeatRef.current);
      const geometricDragMode = isGeometricDragMode(drag.mode) ? drag.mode : null;
      const audioDragMode = isAudioEditMode(drag.mode) ? (drag.mode as AudioClipDragMode) : null;

      const paintAudioPreviews = (next: Map<ClipId, MovePreviewEntry>) => {
        if (!audioDragMode) return;
        const pixelsPerBeat = pixelsPerBeatRef.current;
        const baselines = buildBaselinePreviewMap(drag, next.keys());
        for (const [clipId, entry] of next) {
          if (entry.kind !== "audio") continue;
          const element = clipElementsByIdRef.current.get(clipId);
          const baseline = baselines.get(clipId)?.clip as AudioClip | undefined;
          if (!element || !baseline) continue;
          paintAudioClipPreview(
            element,
            entry.clip as AudioClip,
            baseline,
            pixelsPerBeat,
            audioDragMode,
          );
        }
      };

      const commitPreview = (next: Map<ClipId, MovePreviewEntry>) => {
        const fingerprint = movePreviewFingerprint(next);
        if (fingerprint === drag.lastPreviewFingerprint) return;
        drag.lastPreviewFingerprint = fingerprint;
        drag.previewByClipId = next;

        if (geometricDragMode) {
          // Keep move / loop / content-end geometry in React so commits cannot
          // wipe imperative transforms or widths during scroll / zoom.
          setMovePreviewByClipId(next);
          return;
        }

        if (audioDragMode) {
          paintAudioPreviews(next);
          const nextIdKey = previewClipIdKey(next);
          if (nextIdKey !== movePreviewReactIdsRef.current) {
            movePreviewReactIdsRef.current = nextIdKey;
            const dragClipId = drag.clipId;
            setMovePreviewByClipId(buildBaselinePreviewMap(drag, next.keys()));
            // React re-render reapplies baseline left/width when isDragging flips.
            requestAnimationFrame(() => {
              const active = clipDragRefTyped.current;
              if (!active || active.clipId !== dragClipId || !isAudioEditMode(active.mode)) {
                return;
              }
              paintAudioPreviews(active.previewByClipId);
            });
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

      if (drag.mode === "loop-end" && drag.audioSourceClip) {
        const previewClip = resizeAudioClipLoop(
          drag.audioSourceClip,
          drag.startDurationBeats + rawDeltaBeats,
          { maxBeat, snap },
        );
        commitPreview(
          new Map<ClipId, MovePreviewEntry>([
            [drag.clipId, { kind: "audio", clip: previewClip }],
          ]),
        );
        return;
      }

      const destinationTracks = destinationTracksFromProject(currentProject.tracks);
      const trackOffset = resolveClipGroupTrackOffset(
        drag.moveItems,
        drag.clipId,
        resolveTrackIndexFromClientY(clientY),
        destinationTracks,
      );
      const moved = buildClipGroupArrangementMove({
        items: drag.moveItems,
        rawDeltaBeats,
        maxBeat,
        snap,
        trackOffset,
        destinationTracks,
      });
      if (!moved) {
        commitPreview(previewMapFromClipGroupItems(drag.moveItems));
        return;
      }

      commitPreview(previewMapFromClipGroupItems(moved.items));
    },
    [
      beatsPerBar,
      clipDragRef,
      pixelsPerBeatRef,
      projectRef,
      resolveTrackIndexFromClientY,
      snapModeRef,
    ],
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
      const drag = clipDragRefTyped.current;
      if (!drag || drag.pointerId !== pointerId) return;

      drag.unbindWindowListeners?.();
      drag.unbindWindowListeners = null;
      if (drag.movePreviewRafId !== null) {
        cancelAnimationFrame(drag.movePreviewRafId);
        drag.movePreviewRafId = null;
      }

      let commitClientX = drag.lastClientX;
      let commitClientY = drag.lastClientY;

      if (drag.didDrag && drag.canDrag && commit) {
        const flushed = resolveClipDragFlushClient(
          finalClientX,
          finalClientY,
          drag.pendingMoveClient,
          drag.lastClientX,
          drag.lastClientY,
        );
        drag.pendingMoveClient = null;
        applyMovePreview(drag, flushed.clientX, flushed.clientY);
        commitClientX = flushed.clientX;
        commitClientY = flushed.clientY;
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

          if (isMidiEdgeEditMode(drag.mode) && drag.midiSourceClip) {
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
          } else if (
            (isAudioEditMode(drag.mode) || drag.mode === "loop-end") &&
            drag.audioSourceClip
          ) {
            const preview = drag.previewByClipId.get(drag.clipId)?.clip as AudioClip | undefined;
            const current = findAudioClipById(currentProject, drag.clipId);
            if (
              preview &&
              // A new take may start playing mid-drag. This edit was not made for it.
              current?.assetPath === drag.audioSourceClip.assetPath &&
              JSON.stringify(preview) !== JSON.stringify(drag.audioSourceClip)
            ) {
              dispatchRef.current({
                type: "COMMIT_PATCHES",
                patches: [
                  {
                    type: "replaceAudioClip",
                    trackId: drag.trackId,
                    clipId: drag.clipId,
                    clip: { ...preview, otherTakes: current.otherTakes },
                  },
                ],
              });
            }
          } else if (drag.mode === "move" && drag.moveItems.length > 0) {
            // As they are now: an AI take may have arrived during the drag.
            const moveItems = drag.moveItems.map((item) => ({
              ...item,
              clip: findAudioClipById(currentProject, item.clip.id) ?? item.clip,
            }));
            const destinationTracks = destinationTracksFromProject(
              currentProject.tracks,
            );
            const trackOffset = resolveClipGroupTrackOffset(
              moveItems,
              drag.clipId,
              resolveTrackIndexFromClientY(commitClientY),
              destinationTracks,
            );
            const moved = buildClipGroupArrangementMove({
              items: moveItems,
              rawDeltaBeats: rawDelta,
              maxBeat,
              snap,
              trackOffset,
              destinationTracks,
            });
            if (moved && moved.patches.length > 0) {
              dispatchRef.current({
                type: "COMMIT_PATCHES",
                patches: moved.patches,
              });
            }
          }
        }
      } else {
        setClipSelection(drag.clipId, drag.trackId, drag.additive);
      }

      if (isGeometricDragMode(drag.mode)) {
        for (const clipId of drag.previewByClipId.keys()) {
          const element = clipElementsByIdRef.current.get(clipId);
          if (!element) continue;
          clearGeometricClipPreview(element);
        }
      }

      if (isAudioEditMode(drag.mode) && drag.audioSourceClip) {
        const baselines = buildBaselinePreviewMap(drag, drag.previewByClipId.keys());
        const pixelsPerBeat = pixelsPerBeatRef.current;
        const restoreFromPreview = Boolean(drag.didDrag && commit);
        for (const clipId of drag.previewByClipId.keys()) {
          const element = clipElementsByIdRef.current.get(clipId);
          if (!element) continue;
          const restoreClip = restoreFromPreview
            ? ((drag.previewByClipId.get(clipId)?.clip as AudioClip | undefined) ?? null)
            : ((baselines.get(clipId)?.clip as AudioClip | undefined) ?? drag.audioSourceClip);
          clearAudioClipPreview(
            element,
            restoreClip,
            pixelsPerBeat,
            drag.mode as AudioClipDragMode,
            restoreFromPreview ? { deferWaveformClear: true } : undefined,
          );
        }
      }

      movePreviewReactIdsRef.current = null;
      clearActiveClipDragCursor();
      endArrangementPointerDrag();
      clipDragRefTyped.current = null;
      setMovePreviewByClipId(null);
    },
    [
      applyMovePreview,
      beatsPerBar,
      clipDragRef,
      dispatchRef,
      pixelsPerBeatRef,
      projectRef,
      resolveTrackIndexFromClientY,
      setClipSelection,
      snapModeRef,
      suppressLaneClickRef,
    ],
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
      if (mode === "content-end" && track.kind !== "midi") return;
      if (isAudioEditMode(mode) && track.kind !== "audio") return;
      if (clipDragRefTyped.current || marqueeDragRef.current) return;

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

      beginArrangementPointerDrag();
      if (canDrag && mode !== "move") {
        applyActiveClipDragCursor(mode);
      }

      let sourceDurationBeats: number | null = null;
      if (isAudioEditMode(mode) && track.kind === "audio") {
        const cacheStatus = waveformCache.getStatus((clip as AudioClip).assetPath);
        if (cacheStatus.state === "ready") {
          sourceDurationBeats = audioSourceDurationBeats(
            cacheStatus.entry.durationSeconds,
            currentProject.tempo,
            (clip as AudioClip).alignment,
          );
        }
      }

      const isMidiEdgeDrag =
        track.kind === "midi" && isMidiEdgeEditMode(mode);
      const isAudioEdgeOrLoopDrag =
        track.kind === "audio" && (isAudioEditMode(mode) || mode === "loop-end");

      const dragState: ClipDragState = {
        mode,
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        lastClientX: event.clientX,
        lastClientY: event.clientY,
        didDrag: false,
        canDrag,
        additive: event.shiftKey || event.metaKey || event.ctrlKey,
        trackId: track.id,
        clipId: clip.id,
        startDurationBeats: clip.durationBeats,
        moveItems,
        midiSourceClip: isMidiEdgeDrag ? (clip as MidiClip) : null,
        audioSourceClip: isAudioEdgeOrLoopDrag ? (clip as AudioClip) : null,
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
        unbindWindowListeners: null,
      };

      dragState.windowHandlers = {
        move: (pointerEvent: PointerEvent) => {
          const active = clipDragRefTyped.current;
          if (!active || active.pointerId !== pointerEvent.pointerId || !active.canDrag) return;

          const deltaXPx = pointerEvent.clientX - active.startClientX;
          const deltaYPx = pointerEvent.clientY - active.startClientY;
          if (!active.didDrag && hasExceededDragThreshold(deltaXPx, deltaYPx)) {
            active.didDrag = true;
            if (active.mode === "move") {
              applyActiveClipDragCursor("move");
              if (!currentProject.selection.clipIds.includes(active.clipId)) {
                setClipIdsSelection([active.clipId]);
                active.moveItems = resolveMoveItems(active.trackId, active.clipId, [active.clipId]);
              }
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

      clipDragRefTyped.current = dragState;
      event.currentTarget.setPointerCapture(event.pointerId);
      dragState.unbindWindowListeners = bindWindowPointerListeners(
        dragState.windowHandlers,
        { moveListenerOptions: { passive: false } },
      );
    },
    [
      clipDragRef,
      finishClipDrag,
      marqueeDragRef,
      projectRef,
      resolveMoveItems,
      setClipIdsSelection,
      updateMovePreview,
    ],
  );

  useEffect(() => {
    return () => {
      const drag = clipDragRefTyped.current;
      if (drag) {
        if (drag.movePreviewRafId !== null) {
          cancelAnimationFrame(drag.movePreviewRafId);
        }
        drag.unbindWindowListeners?.();
        drag.unbindWindowListeners = null;
        clearActiveClipDragCursor();
        endArrangementPointerDrag();
        clipDragRefTyped.current = null;
      }
    };
  }, [clipDragRef]);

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

  return {
    movePreviewByClipId,
    beginClipDrag,
    bindClipElement,
  };
}
