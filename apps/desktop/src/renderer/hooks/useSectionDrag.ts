"use client";

import {
  useCallback,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useLayoutEffect,
} from "react";
import { useRafCoalescedWindowPointerSession } from "@/hooks/useRafCoalescedWindowPointerSession";
import {
  resizeSectionBounds,
  sectionDropBar,
  sectionRange,
  type SectionResizeEdge,
} from "@composer/song/section-edit";
import {
  hideSectionReorderOverlay,
  paintSectionReorderOverlay,
  showSectionReorderOverlay,
} from "@/lib/editor/section-reorder-overlay";
import { pointerXToContentPx, pxToBeat } from "@/lib/editor/zoom";
import type { Bar, Project, Section, SectionId, StoreAction } from "@composer/song";

const REORDER_DRAG_THRESHOLD_PX = 4;

type SectionDragMode = "reorder" | SectionResizeEdge;

type SectionDragState = {
  sectionId: SectionId;
  mode: SectionDragMode;
  startClientX: number;
  startClientY: number;
  startBar: Bar;
  startBounds: { startBar: Bar; endBar: Bar };
  grabOffsetX: number;
  label: string;
  color: string;
  chipWidth: number;
  chipHeight: number;
  chipTop: number;
  active: boolean;
};

export type UseSectionDragOptions = {
  project: Project;
  dispatch: (action: StoreAction) => void;
  pixelsPerBeat: number;
  beatsPerBar: number;
  editingSectionId: SectionId | null;
  laneRef: RefObject<HTMLDivElement | null>;
  /** Drops a section, with its music, at a bar line of the song as it is now. */
  onMoveSection: (section: Section, toBar: Bar) => void;
};

export function useSectionDrag({
  project,
  dispatch,
  pixelsPerBeat,
  beatsPerBar,
  editingSectionId,
  laneRef,
  onMoveSection,
}: UseSectionDragOptions) {
  const beginWindowPointerSession = useRafCoalescedWindowPointerSession();
  const dragRef = useRef<SectionDragState | null>(null);
  const dragPreviewRef = useRef<{
    sectionId: SectionId;
    startBar: Bar;
    endBar: Bar;
  } | null>(null);
  const latest = useRef({ project, pixelsPerBeat, beatsPerBar, dispatch, laneRef, onMoveSection });
  useLayoutEffect(() => {
    latest.current = { project, pixelsPerBeat, beatsPerBar, dispatch, laneRef, onMoveSection };
  });

  const [dragPreview, setDragPreview] = useState<{
    sectionId: SectionId;
    startBar: Bar;
    endBar: Bar;
  } | null>(null);
  const [reorderPreview, setReorderPreview] = useState<{
    sectionId: SectionId;
    /** Null where a drop changes nothing. */
    toBar: Bar | null;
  } | null>(null);

  const dropBarAt = useCallback((sectionId: SectionId, clientX: number): Bar | null => {
    const { project, pixelsPerBeat, beatsPerBar, laneRef } = latest.current;
    const section = project.sections.find(({ id }) => id === sectionId);
    if (!section) return null;
    const laneLeft = laneRef.current?.getBoundingClientRect().left ?? 0;
    const beat = pxToBeat(pointerXToContentPx(clientX, laneLeft), pixelsPerBeat);
    return sectionDropBar(project, section, beat / beatsPerBar);
  }, []);

  const applyResizeDragPreview = useCallback((clientX: number) => {
    const drag = dragRef.current;
    if (!drag || drag.mode === "reorder") return;

    const deltaBeat = pxToBeat(
      clientX - drag.startClientX,
      latest.current.pixelsPerBeat,
    );
    const deltaBar = Math.round(deltaBeat / latest.current.beatsPerBar);
    const bounds = resizeSectionBounds(
      latest.current.project,
      drag.sectionId,
      drag.mode,
      drag.startBar + deltaBar,
    );
    if (!bounds) return;

    const preview = { sectionId: drag.sectionId, ...bounds };
    dragPreviewRef.current = preview;
    setDragPreview(preview);
  }, []);

  const clearDrag = useCallback(() => {
    dragRef.current = null;
    dragPreviewRef.current = null;
    setDragPreview(null);
    setReorderPreview(null);
    hideSectionReorderOverlay();
  }, []);

  const beginSectionDrag = useCallback(
    (
      event: ReactPointerEvent<HTMLElement>,
      section: Section,
      mode: SectionDragMode,
    ) => {
      if (event.button !== 0 || editingSectionId) return;

      const chipRect = event.currentTarget.getBoundingClientRect();
      const grabOffsetX =
        mode === "reorder" ? event.clientX - chipRect.left : chipRect.width / 2;

      event.preventDefault();
      const dragState: SectionDragState = {
        sectionId: section.id,
        mode,
        startClientX: event.clientX,
        startClientY: event.clientY,
        startBar:
          mode === "reorder"
            ? section.startBar
            : mode === "start"
              ? section.startBar
              : section.endBar,
        startBounds: sectionRange(section),
        grabOffsetX,
        label: section.name,
        color: section.color ?? "var(--color-uncolored-muted)",
        chipWidth: chipRect.width,
        chipHeight: chipRect.height,
        chipTop: chipRect.top,
        active: false,
      };
      dragRef.current = dragState;

      if (mode === "reorder") {
        setReorderPreview(null);
      } else {
        const initialPreview = { sectionId: section.id, ...sectionRange(section) };
        dragPreviewRef.current = initialPreview;
        setDragPreview(initialPreview);
      }

      beginWindowPointerSession({
        pointerId: event.pointerId,
        startClient: { clientX: event.clientX, clientY: event.clientY },
        captureTarget: event.currentTarget,
        moveListenerOptions: { passive: false },
        coalesceMoves: false,
        onMove: (client) => {
          const drag = dragRef.current;
          if (!drag) return;

          if (drag.mode === "reorder") {
            const distance = Math.hypot(
              client.clientX - drag.startClientX,
              client.clientY - drag.startClientY,
            );
            if (distance < REORDER_DRAG_THRESHOLD_PX) return;

            if (!drag.active) {
              drag.active = true;
              showSectionReorderOverlay({
                label: drag.label,
                color: drag.color,
                width: drag.chipWidth,
                height: drag.chipHeight,
                top: drag.chipTop,
                clientX: client.clientX,
                grabOffsetX: drag.grabOffsetX,
              });
            } else {
              paintSectionReorderOverlay(client.clientX, drag.grabOffsetX);
            }

            setReorderPreview({
              sectionId: drag.sectionId,
              toBar: dropBarAt(drag.sectionId, client.clientX),
            });
            return;
          }

          applyResizeDragPreview(client.clientX);
        },
        onUp: (client) => {
          const drag = dragRef.current;
          const preview = dragPreviewRef.current;
          clearDrag();
          if (!drag) return;

          if (drag.mode === "reorder") {
            const distance = Math.hypot(
              client.clientX - drag.startClientX,
              client.clientY - drag.startClientY,
            );
            if (distance < REORDER_DRAG_THRESHOLD_PX) return;

            const toBar = dropBarAt(drag.sectionId, client.clientX);
            const section = latest.current.project.sections.find(
              ({ id }) => id === drag.sectionId,
            );
            if (section && toBar !== null) latest.current.onMoveSection(section, toBar);
            return;
          }

          if (!preview) return;
          if (
            preview.startBar === drag.startBounds.startBar &&
            preview.endBar === drag.startBounds.endBar
          ) {
            return;
          }
          latest.current.dispatch({
            type: "UPDATE_SECTION",
            sectionId: drag.sectionId,
            startBar: preview.startBar,
            endBar: preview.endBar,
          });
        },
        onCancel: () => {
          clearDrag();
        },
      });
    },
    [
      applyResizeDragPreview,
      beginWindowPointerSession,
      clearDrag,
      dropBarAt,
      editingSectionId,
    ],
  );

  return {
    dragPreview,
    reorderPreview,
    beginSectionDrag,
  };
}
