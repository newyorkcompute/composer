"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Palette, Plus, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import { useProjectStore } from "@/hooks/useProjectStore";
import { useSetSelectionBarRange } from "@/hooks/useArrangementSession";
import { playbackEngine } from "@/lib/audio/playback-engine";
import { getActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import {
  domElementToEditorKeyboardNode,
} from "@/lib/editor/editor-history-shortcut";
import {
  barFromBeat,
  barFromLaneClientX,
  defaultSectionInsertionColor,
  defaultSectionInsertionName,
  moveSectionBounds,
  planSectionInsertion,
  resizeSectionBounds,
  sectionMatchingBarRange,
  sectionRange,
  SECTION_COLOR_SWATCHES,
  type SectionInsertionPlan,
  type SectionResizeEdge,
} from "@/lib/editor/section-edit";
import { shouldHandleSectionDeleteKey } from "@/lib/editor/section-keyboard-shortcut";
import {
  barToPx as barToPxZoom,
  previewScaledCssPx,
  pxToBeat,
} from "@/lib/editor/zoom";
import {
  createSectionId,
  type Bar,
  type Project,
  type Section,
  type SectionId,
  type Selection,
} from "@/lib/project";

type SectionMenuState = {
  sectionId: SectionId | null;
  clickedBar: Bar;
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

type RenameSectionEventDetail = {
  sectionId: SectionId;
  name: string;
  cancelOnEscape?: boolean;
  previousSelection?: Selection;
};

const RENAME_SECTION_EVENT = "composer:rename-section";

function requestSectionRename(detail: RenameSectionEventDetail) {
  window.dispatchEvent(
    new CustomEvent<RenameSectionEventDetail>(RENAME_SECTION_EVENT, { detail }),
  );
}

function barRangeForInsertionPlan(
  project: Project,
  plan: SectionInsertionPlan,
): { startBar: Bar; endBar: Bar } {
  if (plan.kind === "add") {
    return { startBar: plan.startBar, endBar: plan.endBar };
  }
  const source = project.sections.find((section) => section.id === plan.sectionId);
  return { startBar: plan.bar, endBar: source?.endBar ?? plan.bar };
}

function useSectionInsertion() {
  const { project, dispatch } = useProjectStore();
  const setSelectionBarRange = useSetSelectionBarRange();

  const insertSectionAtBar = useCallback(
    (startBar: Bar): boolean => {
      const plan = planSectionInsertion(
        project.sections,
        project.lengthBars,
        startBar,
      );
      if (!plan) return false;

      const previousSelection = project.selection;
      const newSectionId = createSectionId("sec");
      const name = defaultSectionInsertionName(project.sections, plan);
      const barRange = barRangeForInsertionPlan(project, plan);

      if (plan.kind === "split") {
        const source = project.sections.find((section) => section.id === plan.sectionId);
        if (!source) return false;

        dispatch({
          type: "SPLIT_SECTION",
          sectionId: plan.sectionId,
          bar: plan.bar,
          newSection: {
            id: newSectionId,
            name,
            color: source.color,
          },
        });
      } else {
        dispatch({
          type: "ADD_SECTION",
          section: {
            id: newSectionId,
            name,
            startBar: plan.startBar,
            endBar: plan.endBar,
            color: defaultSectionInsertionColor(project.sections),
          },
        });
      }

      setSelectionBarRange(barRange, {
        trackIds: [],
        clipIds: [],
        noteIds: [],
      });
      requestSectionRename({
        sectionId: newSectionId,
        name,
        cancelOnEscape: true,
        previousSelection,
      });
      return true;
    },
    [dispatch, project, setSelectionBarRange],
  );

  return { project, dispatch, insertSectionAtBar };
}

export function SectionAddButton() {
  const { project, insertSectionAtBar } = useSectionInsertion();
  const { beatsPerBar } = project.timeSignature;

  const handleAddSection = () => {
    const currentBar = barFromBeat(
      playbackEngine.getCurrentBeat(),
      beatsPerBar,
      project.lengthBars,
    );
    insertSectionAtBar(currentBar);
  };

  return (
    <button
      type="button"
      className="editor-section-add"
      onClick={handleAddSection}
      title="Add a section at the playhead marker. Right-click the section lane to add at a specific bar."
      aria-label="Add section at playhead marker. Right-click the section lane to add at a specific bar."
    >
      <Plus size={12} />
      Section
    </button>
  );
}

export function SectionLane() {
  const { project, dispatch, insertSectionAtBar } = useSectionInsertion();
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
  const skipBlurCommitRef = useRef(false);
  const [editingSectionId, setEditingSectionId] = useState<SectionId | null>(null);
  const [editingName, setEditingName] = useState("");
  const [pendingCreationRename, setPendingCreationRename] = useState<Selection | null>(
    null,
  );
  const [menu, setMenu] = useState<SectionMenuState>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [dragPreview, setDragPreview] = useState<{
    sectionId: SectionId;
    startBar: Bar;
    endBar: Bar;
  } | null>(null);

  const menuInsertionPlan = useMemo(() => {
    if (!menu) return null;
    return planSectionInsertion(
      project.sections,
      project.lengthBars,
      menu.clickedBar,
    );
  }, [menu, project.lengthBars, project.sections]);

  useEffect(() => {
    dragPreviewRef.current = dragPreview;
  }, [dragPreview]);

  useEffect(() => {
    const handleRenameRequest = (event: Event) => {
      const detail = (event as CustomEvent<RenameSectionEventDetail>).detail;
      if (!detail?.sectionId) return;
      skipBlurCommitRef.current = false;
      setEditingSectionId(detail.sectionId);
      setEditingName(detail.name);
      setPendingCreationRename(
        detail.cancelOnEscape ? (detail.previousSelection ?? null) : null,
      );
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

  const barFromContextEvent = useCallback(
    (clientX: number): Bar => {
      const laneLeft = laneRef.current?.getBoundingClientRect().left ?? 0;
      return barFromLaneClientX(
        clientX,
        laneLeft,
        beatsPerBar,
        pixelsPerBeat,
        project.lengthBars,
      );
    },
    [beatsPerBar, pixelsPerBeat, project.lengthBars],
  );

  const selectSection = (section: Section) => {
    setSelectionBarRange(sectionRange(section), {
      trackIds: [],
      clipIds: [],
      noteIds: [],
    });
  };

  const removeSection = useCallback(
    (sectionId: SectionId) => {
      dispatch({ type: "REMOVE_SECTION", sectionId });
    },
    [dispatch],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;

      const selectedSection = sectionMatchingBarRange(
        project.sections,
        project.selection.barRange,
      );
      if (
        !shouldHandleSectionDeleteKey({
          key: event.key,
          metaKey: event.metaKey,
          ctrlKey: event.ctrlKey,
          altKey: event.altKey,
          shiftKey: event.shiftKey,
          repeat: event.repeat,
          target: domElementToEditorKeyboardNode(
            event.target instanceof Element ? event.target : null,
          ),
          activeEditingSurface: getActiveEditingSurface(),
          hasSelectedSection: selectedSection !== undefined,
          hasTrackSelection: project.selection.trackIds.length > 0,
          hasClipSelection: project.selection.clipIds.length > 0,
          hasNoteSelection: project.selection.noteIds.length > 0,
          isRenaming: editingSectionId !== null,
        })
      ) {
        return;
      }

      event.preventDefault();
      removeSection(selectedSection!.id);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editingSectionId, project, removeSection]);

  const startRename = (section: Section) => {
    setMenu(null);
    skipBlurCommitRef.current = false;
    setPendingCreationRename(null);
    setEditingSectionId(section.id);
    setEditingName(section.name);
  };

  const commitRename = () => {
    if (!editingSectionId) return;
    dispatch({ type: "UPDATE_SECTION", sectionId: editingSectionId, name: editingName });
    skipBlurCommitRef.current = false;
    setEditingSectionId(null);
    setEditingName("");
    setPendingCreationRename(null);
  };

  const cancelRename = () => {
    if (pendingCreationRename) {
      dispatch({ type: "UNDO" });
      setSelectionBarRange(pendingCreationRename.barRange, {
        trackIds: [...pendingCreationRename.trackIds],
        clipIds: [...pendingCreationRename.clipIds],
        noteIds: [...pendingCreationRename.noteIds],
      });
      setPendingCreationRename(null);
      setEditingSectionId(null);
      setEditingName("");
      return;
    }

    setEditingSectionId(null);
    setEditingName("");
  };

  const handleAddSectionHere = () => {
    if (!menu) return;
    const clickedBar = menu.clickedBar;
    setMenu(null);
    insertSectionAtBar(clickedBar);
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
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    if (event.repeat || editingSectionId) return;
    event.preventDefault();
    removeSection(section.id);
  };

  const openContextMenu = (
    event: React.MouseEvent<HTMLElement>,
    sectionId: SectionId | null,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu({
      sectionId,
      clickedBar: barFromContextEvent(event.clientX),
      x: event.clientX,
      y: event.clientY,
    });
  };

  return (
    <div
      ref={laneRef}
      className="editor-section-lane"
      style={{ width: previewScaledCssPx(totalWidth) }}
      aria-label="Song sections"
      onContextMenu={(event) => {
        if ((event.target as HTMLElement).closest(".editor-section-chip")) return;
        openContextMenu(event, null);
      }}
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
              selectSection(section);
              openContextMenu(event, section.id);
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
                onBlur={() => {
                  if (skipBlurCommitRef.current) {
                    skipBlurCommitRef.current = false;
                    return;
                  }
                  commitRename();
                }}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key === "Enter") commitRename();
                  if (event.key === "Escape") {
                    event.preventDefault();
                    skipBlurCommitRef.current = true;
                    cancelRename();
                  }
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
          role="menu"
          aria-label="Section actions"
          onPointerDown={(event) => event.stopPropagation()}
        >
          {menu.sectionId && (() => {
            const section = project.sections.find(
              (candidate) => candidate.id === menu.sectionId,
            );
            if (!section) return null;
            return (
              <>
                <button type="button" role="menuitem" onClick={() => startRename(section)}>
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
                      role="menuitem"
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
                  role="menuitem"
                  className="is-danger"
                  onClick={() => {
                    removeSection(section.id);
                    setMenu(null);
                  }}
                >
                  <Trash2 size={12} />
                  Delete
                </button>
              </>
            );
          })()}
          <button
            type="button"
            role="menuitem"
            disabled={!menuInsertionPlan}
            onClick={handleAddSectionHere}
          >
            <Plus size={12} />
            Add Section Here
          </button>
        </div>
      )}
    </div>
  );
}
