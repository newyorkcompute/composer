"use client";

import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useRafCoalescedWindowPointerSession } from "@/hooks/useRafCoalescedWindowPointerSession";
import {
  sectionIndexInTimelineOrder,
  sortedProjectSections,
} from "@/lib/editor/section-edit";
import type { Project, Section, SectionId, StoreAction } from "@/lib/project";

const DRAG_THRESHOLD_PX = 4;

type SectionReorderDragState = {
  sectionId: SectionId;
  fromIndex: number;
  startClientX: number;
  startClientY: number;
  itemRects: DOMRect[];
};

export type UseSectionGutterReorderOptions = {
  project: Project;
  dispatch: (action: StoreAction) => void;
  listRef: React.RefObject<HTMLDivElement | null>;
};

export function useSectionGutterReorder({
  project,
  dispatch,
  listRef,
}: UseSectionGutterReorderOptions) {
  const beginWindowPointerSession = useRafCoalescedWindowPointerSession();
  const dragRef = useRef<SectionReorderDragState | null>(null);
  const projectRef = useRef(project);
  useLayoutEffect(() => {
    projectRef.current = project;
  });
  const dispatchRef = useRef(dispatch);
  useLayoutEffect(() => {
    dispatchRef.current = dispatch;
  });
  const listRefStable = useRef(listRef);
  useLayoutEffect(() => {
    listRefStable.current = listRef;
  });

  const [draggingSectionId, setDraggingSectionId] = useState<SectionId | null>(null);
  const [targetIndex, setTargetIndex] = useState<number | null>(null);

  const measureItemRects = useCallback((): DOMRect[] => {
    const list = listRefStable.current.current;
    if (!list) return [];
    return [...list.querySelectorAll<HTMLElement>("[data-section-reorder-id]")].map(
      (element) => element.getBoundingClientRect(),
    );
  }, []);

  const resolveTargetIndex = useCallback((clientX: number, clientY: number) => {
    const drag = dragRef.current;
    if (!drag) return 0;

    const { itemRects } = drag;
    if (itemRects.length === 0) return drag.fromIndex;

    for (let index = 0; index < itemRects.length; index += 1) {
      const rect = itemRects[index]!;
      const beforeMidpoint = clientX < rect.left + rect.width / 2;
      if (clientY < rect.bottom && clientY >= rect.top - 6) {
        if (beforeMidpoint) return index;
        if (index === itemRects.length - 1) return index;
      }
    }

    let nearest = drag.fromIndex;
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (let index = 0; index < itemRects.length; index += 1) {
      const rect = itemRects[index]!;
      const centerX = rect.left + rect.width / 2;
      const distance = Math.abs(clientX - centerX);
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearest = index;
      }
    }
    return nearest;
  }, []);

  const clearDrag = useCallback(() => {
    dragRef.current = null;
    setDraggingSectionId(null);
    setTargetIndex(null);
  }, []);

  const beginSectionReorder = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>, section: Section) => {
      if (event.button !== 0) return;

      const fromIndex = sectionIndexInTimelineOrder(
        projectRef.current.sections,
        section.id,
      );
      if (fromIndex < 0) return;

      event.preventDefault();
      event.stopPropagation();

      const itemRects = measureItemRects();
      dragRef.current = {
        sectionId: section.id,
        fromIndex,
        startClientX: event.clientX,
        startClientY: event.clientY,
        itemRects,
      };

      beginWindowPointerSession({
        pointerId: event.pointerId,
        startClient: { clientX: event.clientX, clientY: event.clientY },
        captureTarget: event.currentTarget,
        moveListenerOptions: { passive: false },
        coalesceMoves: false,
        onMove: (client) => {
          const drag = dragRef.current;
          if (!drag) return;
          const distance = Math.hypot(
            client.clientX - drag.startClientX,
            client.clientY - drag.startClientY,
          );
          if (distance < DRAG_THRESHOLD_PX) return;
          setDraggingSectionId(drag.sectionId);
          setTargetIndex(resolveTargetIndex(client.clientX, client.clientY));
        },
        onUp: (client) => {
          const drag = dragRef.current;
          clearDrag();
          if (!drag) return;

          const distance = Math.hypot(
            client.clientX - drag.startClientX,
            client.clientY - drag.startClientY,
          );
          if (distance < DRAG_THRESHOLD_PX) return;

          const dropIndex = resolveTargetIndex(client.clientX, client.clientY);
          if (dropIndex === drag.fromIndex) return;

          const ordered = sortedProjectSections(projectRef.current.sections);
          const boundedDrop = Math.min(Math.max(0, dropIndex), ordered.length - 1);
          dispatchRef.current({
            type: "REORDER_SECTIONS",
            sectionId: drag.sectionId,
            toIndex: boundedDrop,
          });
        },
        onCancel: () => {
          clearDrag();
        },
      });
    },
    [beginWindowPointerSession, clearDrag, measureItemRects, resolveTargetIndex],
  );

  const orderedSections = sortedProjectSections(project.sections);

  return {
    orderedSections,
    draggingSectionId,
    targetIndex,
    beginSectionReorder,
  };
}