"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Palette, Plus, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import { useProjectStore } from "@/hooks/useProjectStore";
import { useSetSelectionBarRange } from "@/hooks/useArrangementSession";
import { useSectionDrag } from "@/hooks/useSectionDrag";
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
  planSectionInsertion,
  projectWithSectionReorderPreview,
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
  const skipBlurCommitRef = useRef(false);
  const [editingSectionId, setEditingSectionId] = useState<SectionId | null>(null);
  const [editingName, setEditingName] = useState("");
  const pendingCreationRenameRef = useRef<Selection | null>(null);
  const [menu, setMenu] = useState<SectionMenuState>(null);

  const { dragPreview, reorderPreview, beginSectionDrag } = useSectionDrag({
    project,
    dispatch,
    pixelsPerBeat,
    beatsPerBar,
    editingSectionId,
    laneRef,
  });

  const displayProject = useMemo(
    () =>
      projectWithSectionReorderPreview(
        project,
        reorderPreview?.sectionId ?? null,
        reorderPreview?.toIndex ?? null,
      ),
    [project, reorderPreview],
  );

  const menuInsertionPlan = useMemo(() => {
    if (!menu) return null;
    return planSectionInsertion(
      project.sections,
      project.lengthBars,
      menu.clickedBar,
    );
  }, [menu, project.lengthBars, project.sections]);

  useEffect(() => {
    const handleRenameRequest = (event: Event) => {
      const detail = (event as CustomEvent<RenameSectionEventDetail>).detail;
      if (!detail?.sectionId) return;
      skipBlurCommitRef.current = false;
      setEditingSectionId(detail.sectionId);
      setEditingName(detail.name);
      pendingCreationRenameRef.current = detail.cancelOnEscape
        ? (detail.previousSelection ?? null)
        : null;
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
  const removeSectionRef = useRef(removeSection);
  useLayoutEffect(() => {
    removeSectionRef.current = removeSection;
  });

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
      removeSectionRef.current(selectedSection!.id);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editingSectionId, project]);

  const startRename = (section: Section) => {
    setMenu(null);
    skipBlurCommitRef.current = false;
    pendingCreationRenameRef.current = null;
    setEditingSectionId(section.id);
    setEditingName(section.name);
  };

  const commitRename = () => {
    if (!editingSectionId) return;
    dispatch({ type: "UPDATE_SECTION", sectionId: editingSectionId, name: editingName });
    skipBlurCommitRef.current = false;
    setEditingSectionId(null);
    setEditingName("");
    pendingCreationRenameRef.current = null;
  };

  const cancelRename = () => {
    const pendingCreationRename = pendingCreationRenameRef.current;
    if (pendingCreationRename) {
      dispatch({ type: "UNDO" });
      setSelectionBarRange(pendingCreationRename.barRange, {
        trackIds: [...pendingCreationRename.trackIds],
        clipIds: [...pendingCreationRename.clipIds],
        noteIds: [...pendingCreationRename.noteIds],
      });
      pendingCreationRenameRef.current = null;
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
    mode: "reorder" | SectionResizeEdge,
  ) => {
    selectSection(section);
    setMenu(null);
    beginSectionDrag(event, section, mode);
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
      {displayProject.sections.map((section) => {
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
        const isDragging =
          dragPreview?.sectionId === section.id ||
          reorderPreview?.sectionId === section.id;
        const chipClassName = `editor-section-chip ${isSelected ? "is-selected" : ""} ${
          isDragging ? "is-dragging" : ""
        }`;
        const chipStyle = {
          left: previewScaledCssPx(left),
          width: previewScaledCssPx(width),
          backgroundColor: section.color ?? "var(--gray-500)",
        };
        const chipChildren = (
          <>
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
              <span
                className="editor-section-label"
                title={`${section.name} — drag to reorder`}
              >
                {section.name}
              </span>
            )}
            <span
              className="editor-section-resize-handle is-end"
              onPointerDown={(event) => {
                event.stopPropagation();
                beginDrag(event, section, "end");
              }}
              aria-hidden
            />
          </>
        );
        const chipHandlers = {
          onClick: () => selectSection(section),
          onContextMenu: (event: React.MouseEvent<HTMLElement>) => {
            selectSection(section);
            openContextMenu(event, section.id);
          },
          onDoubleClick: (event: React.MouseEvent<HTMLElement>) => {
            event.preventDefault();
            startRename(section);
          },
          onKeyDown: (event: React.KeyboardEvent<HTMLElement>) =>
            handleSectionKeyDown(event, section),
          onPointerDown: (event: React.PointerEvent<HTMLElement>) =>
            beginDrag(event, section, "reorder"),
        };

        if (isEditing) {
          return (
            // react-doctor-disable-next-line react-doctor/prefer-tag-over-role -- rename input cannot be nested inside button
            <div
              key={section.id}
              role="button"
              tabIndex={0}
              className={chipClassName}
              style={chipStyle}
              aria-pressed={isSelected}
              {...chipHandlers}
            >
              {chipChildren}
            </div>
          );
        }

        return (
          <button
            key={section.id}
            type="button"
            className={chipClassName}
            style={chipStyle}
            aria-pressed={isSelected}
            {...chipHandlers}
          >
            {chipChildren}
          </button>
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
