"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useLayoutEffect,
} from "react";
import { useRafCoalescedWindowPointerSession } from "@/hooks/useRafCoalescedWindowPointerSession";
import {
  resizeSectionBounds,
  sectionIndexInTimelineOrder,
  sectionRange,
  sortedProjectSections,
  type SectionResizeEdge,
} from "@composer/song/section-edit";
import { resolveSectionReorderTargetIndex } from "@/lib/editor/section-pointer";
import {
  hideSectionReorderOverlay,
  paintSectionReorderOverlay,
  showSectionReorderOverlay,
} from "@/lib/editor/section-reorder-overlay";
import { pxToBeat } from "@/lib/editor/zoom";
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
  fromIndex: number;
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
};

export function useSectionDrag({
  project,
  dispatch,
  pixelsPerBeat,
  beatsPerBar,
  editingSectionId,
  laneRef,
}: UseSectionDragOptions) {
  const beginWindowPointerSession = useRafCoalescedWindowPointerSession();
  const dragRef = useRef<SectionDragState | null>(null);
  const dragPreviewRef = useRef<{
    sectionId: SectionId;
    startBar: Bar;
    endBar: Bar;
  } | null>(null);
  const projectRef = useRef(project);
  useLayoutEffect(() => {
    projectRef.current = project;
  });
  const pixelsPerBeatRef = useRef(pixelsPerBeat);
  useLayoutEffect(() => {
    pixelsPerBeatRef.current = pixelsPerBeat;
  });
  const beatsPerBarRef = useRef(beatsPerBar);
  useLayoutEffect(() => {
    beatsPerBarRef.current = beatsPerBar;
  });
  const dispatchRef = useRef(dispatch);
  useLayoutEffect(() => {
    dispatchRef.current = dispatch;
  });
  const laneRefStable = useRef(laneRef);
  useLayoutEffect(() => {
    laneRefStable.current = laneRef;
  });

  const [dragPreview, setDragPreview] = useState<{
    sectionId: SectionId;
    startBar: Bar;
    endBar: Bar;
  } | null>(null);
  const [reorderPreview, setReorderPreview] = useState<{
    sectionId: SectionId;
    fromIndex: number;
    toIndex: number;
  } | null>(null);

  useEffect(() => {
    dragPreviewRef.current = dragPreview;
  }, [dragPreview]);

  const laneRectLeft = useCallback(() => {
    return laneRefStable.current.current?.getBoundingClientRect().left ?? 0;
  }, []);

  const applyResizeDragPreview = useCallback((clientX: number) => {
    const drag = dragRef.current;
    if (!drag || drag.mode === "reorder") return;

    const deltaBeat = pxToBeat(
      clientX - drag.startClientX,
      pixelsPerBeatRef.current,
    );
    const deltaBar = Math.round(deltaBeat / beatsPerBarRef.current);
    const bounds = resizeSectionBounds(
      projectRef.current,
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

      const fromIndex = sectionIndexInTimelineOrder(
        projectRef.current.sections,
        section.id,
      );
      if (fromIndex < 0) return;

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
        fromIndex,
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

            const toIndex = resolveSectionReorderTargetIndex(
              projectRef.current,
              drag.sectionId,
              client.clientX,
              laneRectLeft(),
              pixelsPerBeatRef.current,
              beatsPerBarRef.current,
            );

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
              fromIndex: drag.fromIndex,
              toIndex,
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

            const toIndex = resolveSectionReorderTargetIndex(
              projectRef.current,
              drag.sectionId,
              client.clientX,
              laneRectLeft(),
              pixelsPerBeatRef.current,
              beatsPerBarRef.current,
            );
            if (toIndex === drag.fromIndex) return;

            const maxIndex = sortedProjectSections(projectRef.current.sections).length - 1;
            dispatchRef.current({
              type: "REORDER_SECTIONS",
              sectionId: drag.sectionId,
              toIndex: Math.min(Math.max(0, toIndex), maxIndex),
            });
            return;
          }

          if (!preview) return;
          if (
            preview.startBar === drag.startBounds.startBar &&
            preview.endBar === drag.startBounds.endBar
          ) {
            return;
          }
          dispatchRef.current({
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
      editingSectionId,
      laneRectLeft,
    ],
  );

  return {
    dragPreview,
    reorderPreview,
    beginSectionDrag,
  };
}
