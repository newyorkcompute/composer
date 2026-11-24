"use client";

import { useRef, type CSSProperties } from "react";
import { GripVertical } from "lucide-react";
import { SectionAddButton } from "./SectionLane";
import { useProjectStore } from "@/hooks/useProjectStore";
import { useSectionGutterReorder } from "@/hooks/useSectionGutterReorder";
import { useSetSelectionBarRange } from "@/hooks/useArrangementSession";
import { sectionRange } from "@/lib/editor/section-edit";
import type { Section } from "@/lib/project";

function sectionReorderPreviewOrder(
  sections: readonly Section[],
  draggingSectionId: string | null,
  targetIndex: number | null,
): Section[] {
  if (!draggingSectionId || targetIndex == null) return [...sections];

  const order = [...sections];
  const fromIndex = order.findIndex((section) => section.id === draggingSectionId);
  if (fromIndex < 0 || fromIndex === targetIndex) return order;
  const [moved] = order.splice(fromIndex, 1);
  order.splice(targetIndex, 0, moved);
  return order;
}

export function SectionGutterStrip() {
  const { project, dispatch } = useProjectStore();
  const setSelectionBarRange = useSetSelectionBarRange();
  const listRef = useRef<HTMLDivElement>(null);
  const {
    orderedSections,
    draggingSectionId,
    targetIndex,
    beginSectionReorder,
  } = useSectionGutterReorder({ project, dispatch, listRef });

  const previewSections = sectionReorderPreviewOrder(
    orderedSections,
    draggingSectionId,
    targetIndex,
  );

  const selectSection = (section: Section) => {
    setSelectionBarRange(sectionRange(section), {
      trackIds: [],
      clipIds: [],
      noteIds: [],
    });
  };

  if (orderedSections.length === 0) {
    return (
      <div className="editor-section-gutter-strip">
        <SectionAddButton />
      </div>
    );
  }

  return (
    <div className="editor-section-gutter-strip">
      <SectionAddButton />
      <div
        ref={listRef}
        className="editor-section-gutter-list"
        aria-label="Song section order"
        title="Drag sections to reorder the arrangement timeline"
      >
        {previewSections.map((section) => {
          const isDragging = draggingSectionId === section.id;
          const isDropBefore =
            targetIndex != null &&
            draggingSectionId != null &&
            !isDragging &&
            orderedSections[targetIndex]?.id === section.id;

          return (
            <button
              key={section.id}
              type="button"
              data-section-reorder-id={section.id}
              className={`editor-section-gutter-item ${isDragging ? "is-dragging" : ""} ${
                isDropBefore ? "is-drop-target" : ""
              }`}
              style={
                section.color
                  ? ({ "--section-chip-color": section.color } as CSSProperties)
                  : undefined
              }
              onClick={() => selectSection(section)}
              onPointerDown={(event) => beginSectionReorder(event, section)}
              aria-grabbed={isDragging}
              title={`${section.name} · drag to reorder`}
            >
              <GripVertical size={10} aria-hidden className="editor-section-gutter-grip" />
              <span className="editor-section-gutter-label">{section.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}