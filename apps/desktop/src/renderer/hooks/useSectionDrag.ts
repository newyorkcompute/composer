"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, useLayoutEffect } from "react";
import { useRafCoalescedWindowPointerSession } from "@/hooks/useRafCoalescedWindowPointerSession";
import {
  moveSectionBounds,
  resizeSectionBounds,
  sectionRange,
  type SectionResizeEdge,
} from "@/lib/editor/section-edit";
import { pxToBeat } from "@/lib/editor/zoom";
import type { Bar, Project, Section, SectionId, StoreAction } from "@/lib/project";

type SectionDragState = {
  sectionId: SectionId;
  mode: "move" | SectionResizeEdge;
  startClientX: number;
  startBar: Bar;
  startBounds: { startBar: Bar; endBar: Bar };
};

export type UseSectionDragOptions = {
  project: Project;
  dispatch: (action: StoreAction) => void;
  pixelsPerBeat: number;
  beatsPerBar: number;
  editingSectionId: SectionId | null;
};

export function useSectionDrag({
  project,
  dispatch,
  pixelsPerBeat,
  beatsPerBar,
  editingSectionId,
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

  const [dragPreview, setDragPreview] = useState<{
    sectionId: SectionId;
    startBar: Bar;
    endBar: Bar;
  } | null>(null);

  useEffect(() => {
    dragPreviewRef.current = dragPreview;
  }, [dragPreview]);

  const applyDragPreview = useCallback((clientX: number) => {
    const drag = dragRef.current;
    if (!drag) return;

    const deltaBeat = pxToBeat(
      clientX - drag.startClientX,
      pixelsPerBeatRef.current,
    );
    const deltaBar = Math.round(deltaBeat / beatsPerBarRef.current);
    const bounds =
      drag.mode === "move"
        ? moveSectionBounds(projectRef.current, drag.sectionId, deltaBar)
        : resizeSectionBounds(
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
  }, []);

  const beginSectionDrag = useCallback(
    (
      event: ReactPointerEvent<HTMLElement>,
      section: Section,
      mode: "move" | SectionResizeEdge,
    ) => {
      if (event.button !== 0 || editingSectionId) return;

      event.preventDefault();
      const dragState: SectionDragState = {
        sectionId: section.id,
        mode,
        startClientX: event.clientX,
        startBar: mode === "start" ? section.startBar : section.endBar,
        startBounds: sectionRange(section),
      };
      dragRef.current = dragState;
      const initialPreview = { sectionId: section.id, ...sectionRange(section) };
      dragPreviewRef.current = initialPreview;
      setDragPreview(initialPreview);

      beginWindowPointerSession({
        pointerId: event.pointerId,
        startClient: { clientX: event.clientX, clientY: event.clientY },
        captureTarget: event.currentTarget,
        moveListenerOptions: { passive: false },
        coalesceMoves: false,
        onMove: (client) => {
          applyDragPreview(client.clientX);
        },
        onUp: () => {
          const drag = dragRef.current;
          const preview = dragPreviewRef.current;
          clearDrag();
          if (!drag || !preview) return;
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
    [applyDragPreview, beginWindowPointerSession, clearDrag, editingSectionId],
  );

  return {
    dragPreview,
    beginSectionDrag,
  };
}
