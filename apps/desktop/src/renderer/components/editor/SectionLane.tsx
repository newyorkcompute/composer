"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Palette, Plus, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import { useProjectStore } from "@/hooks/useProjectStore";
import { useSetSelectionBarRange } from "@/hooks/useArrangementSession";
import { playbackEngine } from "@/lib/audio/playback-engine";
import {
  barFromBeat,
  moveSectionBounds,
  nearestSectionAtOrBeforeBar,
  resizeSectionBounds,
  sectionAtBar,
  sectionRange,
  SECTION_COLOR_SWATCHES,
  type SectionResizeEdge,
} from "@/lib/editor/section-edit";
import {
  barToPx as barToPxZoom,
  previewScaledCssPx,
  pxToBeat,
} from "@/lib/editor/zoom";
import { createSectionId, type Bar, type Section, type SectionId } from "@/lib/project";

type SectionMenuState = {
  sectionId: SectionId;
  x: number;
  y: number;
} | null;

type DragState = {
  sectionId: SectionId;
  mode: "move" | SectionResizeEdge;
  pointerId: number;
  startClientX: number;
  startBar: Bar;
  startBounds: { startBar: Bar; endBar: Bar };
};

const RENAME_SECTION_EVENT = "composer:rename-section";

function sectionNameForSplit(section: Section): string {
  return `${section.name} 2`;
}

export function SectionAddButton() {
  const { project, dispatch } = useProjectStore();
  const { beatsPerBar } = project.timeSignature;

  const selectedSection = useMemo(
    () =>
      project.sections.find(
        (section) =>
          project.selection.barRange?.startBar === section.startBar &&
          project.selection.barRange?.endBar === section.endBar,
      ),
    [project.sections, project.selection.barRange],
  );

  const handleAddSection = () => {
    const currentBar = barFromBeat(
      playbackEngine.getCurrentBeat(),
      beatsPerBar,
      project.lengthBars,
    );
    const section =
      sectionAtBar(project.sections, currentBar) ??
      selectedSection ??
      nearestSectionAtOrBeforeBar(project.sections, currentBar);
    if (!section) return;

    const splitBar =
      currentBar > section.startBar && currentBar < section.endBar
        ? currentBar
        : Math.min(section.endBar - 1, Math.max(section.startBar + 1, currentBar));
    if (splitBar <= section.startBar || splitBar >= section.endBar) return;

    const newSection = {
      id: createSectionId("sec"),
      name: sectionNameForSplit(section),
      color: section.color,
    };
    dispatch({
      type: "SPLIT_SECTION",
      sectionId: section.id,
      bar: splitBar,
      newSection,
    });
    window.dispatchEvent(
      new CustomEvent<{ sectionId: SectionId; name: string }>(RENAME_SECTION_EVENT, {
        detail: { sectionId: newSection.id, name: newSection.name },
      }),
    );
  };

  return (
    <button
      type="button"
      className="editor-section-add"
      onClick={handleAddSection}
      title="Split the current section at the playhead"
    >
      <Plus size={12} />
      Section
    </button>
  );
}

export function SectionLane() {
  const { project, dispatch } = useProjectStore();
  const setSelectionBarRange = useSetSelectionBarRange();
  const { pixelsPerBeat } = useArrangementZoom();
  const { beatsPerBar } = project.timeSignature;
  const totalWidth = barToPxZoom(project.lengthBars, beatsPerBar, pixelsPerBeat);
  const laneRef = useRef<HTMLDivElement>(null);
  const dragPreviewRef = useRef<{
    sectionId: SectionId;
    startBar: Bar;
    endBar: Bar;
  } | null>(null);
  const [editingSectionId, setEditingSectionId] = useState<SectionId | null>(null);
  const [editingName, setEditingName] = useState("");
  const [menu, setMenu] = useState<SectionMenuState>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [dragPreview, setDragPreview] = useState<{
    sectionId: SectionId;
    startBar: Bar;
    endBar: Bar;
  } | null>(null);

  useEffect(() => {
    dragPreviewRef.current = dragPreview;
  }, [dragPreview]);

  useEffect(() => {
    const handleRenameRequest = (event: Event) => {
      const detail = (event as CustomEvent<{ sectionId: SectionId; name: string }>).detail;
      if (!detail?.sectionId) return;
      setEditingSectionId(detail.sectionId);
      setEditingName(detail.name);
    };

    window.addEventListener(RENAME_SECTION_EVENT, handleRenameRequest);
    return () => window.removeEventListener(RENAME_SECTION_EVENT, handleRenameRequest);
  }, []);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
    };
  }, [menu]);

  useEffect(() => {
    if (!dragState) return;

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerId !== dragState.pointerId) return;
      event.preventDefault();
      const deltaBeat = pxToBeat(event.clientX - dragState.startClientX, pixelsPerBeat);
      const deltaBar = Math.round(deltaBeat / beatsPerBar);
      const bounds =
        dragState.mode === "move"
          ? moveSectionBounds(project, dragState.sectionId, deltaBar)
          : resizeSectionBounds(
              project,
              dragState.sectionId,
              dragState.mode,
              dragState.startBar + deltaBar,
            );
      if (!bounds) return;
      setDragPreview({ sectionId: dragState.sectionId, ...bounds });
    };

    const commitDrag = (event: PointerEvent) => {
      if (event.pointerId !== dragState.pointerId) return;
      const preview = dragPreviewRef.current;
      setDragState(null);
      setDragPreview(null);
      if (!preview) return;
      if (
        preview.startBar === dragState.startBounds.startBar &&
        preview.endBar === dragState.startBounds.endBar
      ) {
        return;
      }
      dispatch({
        type: "UPDATE_SECTION",
        sectionId: dragState.sectionId,
        startBar: preview.startBar,
        endBar: preview.endBar,
      });
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: false });
    window.addEventListener("pointerup", commitDrag);
    window.addEventListener("pointercancel", commitDrag);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", commitDrag);
      window.removeEventListener("pointercancel", commitDrag);
    };
  }, [beatsPerBar, dispatch, dragState, pixelsPerBeat, project]);

  const selectSection = (section: Section) => {
    setSelectionBarRange(sectionRange(section));
  };

  const startRename = (section: Section) => {
    setMenu(null);
    setEditingSectionId(section.id);
    setEditingName(section.name);
  };

  const commitRename = () => {
    if (!editingSectionId) return;
    dispatch({ type: "UPDATE_SECTION", sectionId: editingSectionId, name: editingName });
    setEditingSectionId(null);
  };

  const cancelRename = () => {
    setEditingSectionId(null);
    setEditingName("");
  };

  const beginDrag = (
    event: React.PointerEvent<HTMLElement>,
    section: Section,
    mode: "move" | SectionResizeEdge,
  ) => {
    if (event.button !== 0 || editingSectionId) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    selectSection(section);
    setMenu(null);
    setDragState({
      sectionId: section.id,
      mode,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startBar: mode === "start" ? section.startBar : section.endBar,
      startBounds: sectionRange(section),
    });
    setDragPreview({ sectionId: section.id, ...sectionRange(section) });
  };

  const handleSectionKeyDown = (
    event: React.KeyboardEvent<HTMLElement>,
    section: Section,
  ) => {
    if (event.key === "Enter") {
      event.preventDefault();
      startRename(section);
      return;
    }
    if (event.key !== "Backspace" && event.key !== "Delete") return;
    event.preventDefault();
    dispatch({ type: "REMOVE_SECTION", sectionId: section.id });
  };

  return (
    <div
      ref={laneRef}
      className="editor-section-lane"
      style={{ width: previewScaledCssPx(totalWidth) }}
      aria-label="Song sections"
    >
      {project.sections.map((section) => {
        const preview =
          dragPreview?.sectionId === section.id
            ? dragPreview
            : { startBar: section.startBar, endBar: section.endBar };
        const left = barToPxZoom(preview.startBar, beatsPerBar, pixelsPerBeat);
        const width = barToPxZoom(preview.endBar - preview.startBar, beatsPerBar, pixelsPerBeat);
        const isSelected =
          project.selection.barRange?.startBar === section.startBar &&
          project.selection.barRange?.endBar === section.endBar;
        const isEditing = editingSectionId === section.id;

        return (
          <div
            key={section.id}
            role="button"
            tabIndex={0}
            className={`editor-section-chip ${isSelected ? "is-selected" : ""} ${
              dragPreview?.sectionId === section.id ? "is-dragging" : ""
            }`}
            style={{
              left: previewScaledCssPx(left),
              width: previewScaledCssPx(width),
              backgroundColor: section.color ?? "var(--gray-500)",
            }}
            onClick={() => selectSection(section)}
            onContextMenu={(event) => {
              event.preventDefault();
              selectSection(section);
              setMenu({ sectionId: section.id, x: event.clientX, y: event.clientY });
            }}
            onDoubleClick={(event) => {
              event.preventDefault();
              startRename(section);
            }}
            onKeyDown={(event) => handleSectionKeyDown(event, section)}
            onPointerDown={(event) => beginDrag(event, section, "move")}
            aria-pressed={isSelected}
          >
            <span
              className="editor-section-resize-handle is-start"
              onPointerDown={(event) => {
                event.stopPropagation();
                beginDrag(event, section, "start");
              }}
              aria-hidden
            />
            {isEditing ? (
              <Input
                className="editor-section-rename-input"
                value={editingName}
                autoFocus
                onChange={(event) => setEditingName(event.target.value)}
                onClick={(event) => event.stopPropagation()}
                onPointerDown={(event) => event.stopPropagation()}
                onBlur={commitRename}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key === "Enter") commitRename();
                  if (event.key === "Escape") cancelRename();
                }}
                aria-label="Section name"
              />
            ) : (
              <span className="editor-section-label">{section.name}</span>
            )}
            <span
              className="editor-section-resize-handle is-end"
              onPointerDown={(event) => {
                event.stopPropagation();
                beginDrag(event, section, "end");
              }}
              aria-hidden
            />
          </div>
        );
      })}
      {menu && (
        <div
          className="editor-section-menu"
          style={{ left: menu.x, top: menu.y }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {(() => {
            const section = project.sections.find((candidate) => candidate.id === menu.sectionId);
            if (!section) return null;
            return (
              <>
                <button type="button" onClick={() => startRename(section)}>
                  Rename
                </button>
                <div className="editor-section-menu-label">
                  <Palette size={12} />
                  Color
                </div>
                <div className="editor-section-color-grid">
                  {SECTION_COLOR_SWATCHES.map((color) => (
                    <button
                      key={color}
                      type="button"
                      className="editor-section-color"
                      style={{ backgroundColor: color }}
                      onClick={() => {
                        dispatch({
                          type: "UPDATE_SECTION",
                          sectionId: section.id,
                          color,
                        });
                        setMenu(null);
                      }}
                      aria-label={`Set section color ${color}`}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  className="is-danger"
                  onClick={() => {
                    dispatch({ type: "REMOVE_SECTION", sectionId: section.id });
                    setMenu(null);
                  }}
                >
                  <Trash2 size={12} />
                  Delete
                </button>
              </>
            );
          })()}
        </div>
      )}
    </div>
  );
}
