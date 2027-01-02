"use client";

import { findAudioClipById } from "@/lib/music/find-audio-clip";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { movePreviewFingerprint } from "@/lib/editor/move-preview-fingerprint";
import {
  addClipCopyPatch,
  projectEndBeat,
  resizeMidiClipContent,
  resizeMidiClipLoop,
  snapBeatsForMode,
  type ClipGroupItem,
  type SnapMode,
} from "@composer/song/clip-edit";
import {
  buildClipGroupArrangementMove,
  previewMapFromClipGroupItems,
  resolveClipGroupTrackOffset,
  type ClipGroupArrangementMove,
} from "@/lib/editor/clip-track-move";
import {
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
import { cachedSourceDurationBeats } from "@/lib/editor/cached-source-duration";
import { resolveClipDragFlushClient } from "@/lib/editor/clip-drag-flush";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import { hasExceededDragThreshold } from "@/lib/editor/piano-roll-note-edit";
import { pxToBeat } from "@/lib/editor/zoom";
import { createClipId } from "@composer/song";
import type {
  AudioClip,
  Beat,
  ClipId,
  MidiClip,
  Project,
  StoreAction,
  Track,
  TrackId,
} from "@composer/song";
import {
  buildBaselinePreviewMap,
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
import { createEdgeAutoScroll, type EdgeAutoScroll } from "@/lib/editor/edge-auto-scroll";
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
  /** The timeline, which can scroll during the drag. */
  scroll: { element: HTMLElement; startLeft: number; atEdge: EdgeAutoScroll } | null;
  lastClientX: number;
  lastClientY: number;
  didDrag: boolean;
  canDrag: boolean;
  additive: boolean;
  trackId: TrackId;
  clipId: ClipId;
  startDurationBeats: number;
  moveItems: readonly ClipGroupItem[];
  /** Option is held, so the originals stay and copies move. */
  copies: boolean;
  /** The ids that copies get, by the id of their original. */
  copyIds: Map<ClipId, ClipId>;
  /** Command or Control is held. */
  ignoresGrid: boolean;
  midiSourceClip: MidiClip | null;
  audioSourceClip: AudioClip | null;
  sourceDurationBeats: number | null;
  startFadeInBeats: number;
  startFadeOutBeats: number;
  previewByClipId: Map<ClipId, MovePreviewEntry>;
  pendingMoveClient: { clientX: number; clientY: number } | null;
  movePreviewRafId: number | null;
  lastPreviewFingerprint: string | null;
  /** What holds the pointer, and so decides the cursor. */
  captureElement: HTMLElement;
  unbindWindowListeners: (() => void) | null;
};

/** How far the pointer has gone along the song, in pixels, however far the view scrolled. */
function draggedPx({ startClientX, scroll }: ClipDragState, clientX: number): number {
  const scrolled = scroll ? scroll.element.scrollLeft - scroll.startLeft : 0;
  return clientX - startClientX + scrolled;
}

type HeldKeys = Pick<PointerEvent | KeyboardEvent, "altKey" | "metaKey" | "ctrlKey">;

function readHeldKeys(drag: ClipDragState, { altKey, metaKey, ctrlKey }: HeldKeys): void {
  drag.copies = drag.mode === "move" && altKey;
  drag.ignoresGrid = metaKey || ctrlKey;
}

function copiesOf(drag: ClipDragState, items: readonly ClipGroupItem[]): ClipGroupItem[] {
  return items.map((item) => {
    const id = drag.copyIds.get(item.clip.id) ?? createClipId();
    drag.copyIds.set(item.clip.id, id);
    return { ...item, clip: { ...item.clip, id } };
  });
}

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
  const [draggedClipId, setDraggedClipId] = useState<ClipId | null>(null);

  // On another track the clip is a new element, which has to take over the pointer.
  useLayoutEffect(() => {
    const drag = clipDragRefTyped.current;
    if (!drag?.didDrag || drag.mode !== "move") return;
    const element = clipElementsByIdRef.current.get(drag.clipId);
    if (!element || element === drag.captureElement) return;
    element.setPointerCapture(drag.pointerId);
    drag.captureElement = element;
    applyActiveClipDragCursor(drag.copies ? "copy" : "move", element);
  }, [clipDragRefTyped, movePreviewByClipId]);

  const snapFor = useCallback(
    (drag: ClipDragState): Beat | null =>
      drag.ignoresGrid ? null : snapBeatsForMode(snapModeRef.current, beatsPerBar),
    [beatsPerBar, snapModeRef],
  );

  /** Where `items`, or copies of them, are with the pointer here. Null where they started. */
  const moveTo = useCallback(
    (
      drag: ClipDragState,
      items: readonly ClipGroupItem[],
      clientX: number,
      clientY: number,
    ): ClipGroupArrangementMove | null => {
      const { tracks, lengthBars } = projectRef.current;
      return buildClipGroupArrangementMove({
        items: drag.copies ? copiesOf(drag, items) : items,
        rawDeltaBeats: pxToBeat(draggedPx(drag, clientX), pixelsPerBeatRef.current),
        maxBeat: projectEndBeat(lengthBars, beatsPerBar),
        snap: snapFor(drag),
        trackOffset: resolveClipGroupTrackOffset(
          items,
          drag.clipId,
          resolveTrackIndexFromClientY(clientY),
          tracks,
        ),
        destinationTracks: tracks,
      });
    },
    [beatsPerBar, pixelsPerBeatRef, projectRef, resolveTrackIndexFromClientY, snapFor],
  );

  const applyMovePreview = useCallback(
    (drag: ClipDragState, clientX: number, clientY: number) => {
      drag.lastClientX = clientX;
      drag.lastClientY = clientY;
      const currentProject = projectRef.current;
      const maxBeat = projectEndBeat(currentProject.lengthBars, beatsPerBar);
      const snap = snapFor(drag);
      const rawDeltaBeats = pxToBeat(draggedPx(drag, clientX), pixelsPerBeatRef.current);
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
            pixelsPerBeat,
          );
        }
      };

      const commitPreview = (next: Map<ClipId, MovePreviewEntry>) => {
        const fingerprint = movePreviewFingerprint(next);
        if (fingerprint === drag.lastPreviewFingerprint) return;
        drag.lastPreviewFingerprint = fingerprint;
        drag.previewByClipId = next;
        setDraggedClipId(drag.clipId);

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
            const rawNewStart = baseline.startBeat + rawDeltaBeats;
            previewClip = trimAudioClipStart(baseline, rawNewStart, trimOptions);
            break;
          }
          case "trim-end": {
            const rawNewEnd = baseline.startBeat + baseline.durationBeats + rawDeltaBeats;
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

      applyActiveClipDragCursor(drag.copies ? "copy" : "move", drag.captureElement);
      const moved = moveTo(drag, drag.moveItems, clientX, clientY);
      commitPreview(previewMapFromClipGroupItems(moved?.items ?? drag.moveItems, drag.moveItems));
    },
    [beatsPerBar, clipDragRef, moveTo, pixelsPerBeatRef, projectRef, snapFor],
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
      drag.scroll?.atEdge.stop();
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
                    clip: {
                      ...preview,
                      otherTakes: current.otherTakes,
                      takeParts: current.takeParts,
                    },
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
            const moved = moveTo(drag, moveItems, commitClientX, commitClientY);
            if (moved && drag.copies) {
              dispatchRef.current({
                type: "COMMIT_PATCHES",
                patches: moved.items.map((item) => addClipCopyPatch(item, item.clip)),
              });
              dispatchRef.current({
                type: "SET_SELECTION",
                selection: {
                  ...currentProject.selection,
                  trackIds: [...new Set(moved.items.map(({ trackId }) => trackId))],
                  clipIds: moved.items.map(({ clip }) => clip.id),
                  noteIds: [],
                },
              });
            } else if (moved) {
              dispatchRef.current({ type: "COMMIT_PATCHES", patches: moved.patches });
            }
          }
        }
      } else {
        setClipSelection(drag.clipId, drag.trackId, drag.additive);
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
            restoreFromPreview ? { deferWaveformClear: true } : undefined,
          );
        }
      }

      movePreviewReactIdsRef.current = null;
      clearActiveClipDragCursor();
      endArrangementPointerDrag();
      clipDragRefTyped.current = null;
      setDraggedClipId(null);
      setMovePreviewByClipId(null);
    },
    [
      applyMovePreview,
      clipDragRef,
      dispatchRef,
      moveTo,
      pixelsPerBeatRef,
      projectRef,
      setClipSelection,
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
        applyActiveClipDragCursor(mode, event.currentTarget);
      }

      const sourceDurationBeats =
        isAudioEditMode(mode) && track.kind === "audio"
          ? cachedSourceDurationBeats(clip as AudioClip, currentProject.tempo)
          : null;

      const isMidiEdgeDrag =
        track.kind === "midi" && isMidiEdgeEditMode(mode);
      const isAudioEdgeOrLoopDrag =
        track.kind === "audio" && (isAudioEditMode(mode) || mode === "loop-end");

      const dragState: ClipDragState = {
        mode,
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        scroll: null,
        lastClientX: event.clientX,
        lastClientY: event.clientY,
        didDrag: false,
        canDrag,
        additive: event.shiftKey || event.metaKey || event.ctrlKey,
        trackId: track.id,
        clipId: clip.id,
        startDurationBeats: clip.durationBeats,
        moveItems,
        copies: false,
        copyIds: new Map(),
        ignoresGrid: false,
        midiSourceClip: isMidiEdgeDrag ? (clip as MidiClip) : null,
        audioSourceClip: isAudioEdgeOrLoopDrag ? (clip as AudioClip) : null,
        sourceDurationBeats,
        startFadeInBeats: (clip as AudioClip).fadeInBeats ?? 0,
        startFadeOutBeats: (clip as AudioClip).fadeOutBeats ?? 0,
        previewByClipId: new Map(),
        pendingMoveClient: null,
        movePreviewRafId: null,
        lastPreviewFingerprint: null,
        captureElement: event.currentTarget,
        unbindWindowListeners: null,
      };

      const previewAgain = () => {
        const { clientX, clientY } = dragState.pendingMoveClient ?? {
          clientX: dragState.lastClientX,
          clientY: dragState.lastClientY,
        };
        queueMovePreview(dragState, clientX, clientY);
      };
      const timeline = event.currentTarget.closest<HTMLElement>(".editor-clip-scroll-wrap");
      if (timeline) {
        dragState.scroll = {
          element: timeline,
          startLeft: timeline.scrollLeft,
          atEdge: createEdgeAutoScroll(timeline, {
            vertical: mode === "move",
            onScroll: previewAgain,
          }),
        };
      }

      const windowHandlers = {
        move: (pointerEvent: PointerEvent) => {
          const active = clipDragRefTyped.current;
          if (!active || active.pointerId !== pointerEvent.pointerId || !active.canDrag) return;

          const deltaXPx = pointerEvent.clientX - active.startClientX;
          const deltaYPx = pointerEvent.clientY - active.startClientY;
          if (!active.didDrag && hasExceededDragThreshold(deltaXPx, deltaYPx)) {
            active.didDrag = true;
            if (active.mode === "move") {
              if (!currentProject.selection.clipIds.includes(active.clipId)) {
                setClipIdsSelection([active.clipId]);
                active.moveItems = resolveMoveItems(active.trackId, active.clipId, [active.clipId]);
              }
            }
          }
          if (!active.didDrag) return;

          pointerEvent.preventDefault();
          readHeldKeys(active, pointerEvent);
          active.scroll?.atEdge.update(pointerEvent);
          queueMovePreview(active, pointerEvent.clientX, pointerEvent.clientY);
        },
        up: (pointerEvent: PointerEvent) => {
          const active = clipDragRefTyped.current;
          if (active) readHeldKeys(active, pointerEvent);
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
        /** Escape puts everything back. Other keys change what the drag does. */
        key: (keyEvent: KeyboardEvent) => {
          if (!dragState.didDrag) return;
          if (keyEvent.key === "Escape") {
            keyEvent.preventDefault();
            keyEvent.stopImmediatePropagation();
            finishClipDrag(dragState.pointerId, false);
            return;
          }
          readHeldKeys(dragState, keyEvent);
          previewAgain();
        },
      };

      clipDragRefTyped.current = dragState;
      event.currentTarget.setPointerCapture(event.pointerId);
      dragState.unbindWindowListeners = bindWindowPointerListeners(windowHandlers, {
        moveListenerOptions: { passive: false },
      });
    },
    [
      clipDragRef,
      finishClipDrag,
      marqueeDragRef,
      projectRef,
      resolveMoveItems,
      setClipIdsSelection,
      queueMovePreview,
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
        drag.scroll?.atEdge.stop();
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
    draggedClipId,
    movePreviewByClipId,
    beginClipDrag,
    bindClipElement,
  };
}
