"use client";

import { barBeats } from "@composer/song/time-signature";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Plus } from "lucide-react";
import { EditorButton, RenameInput } from "@/components/ui/editor-chrome";
import { createMenuController } from "@composer/ui/components/menu";
import {
  SectionContextMenu,
  type SectionContextMenuPayload,
} from "./SectionContextMenu";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import { useProjectStore } from "@/hooks/useProjectStore";
import { useSetSelectionBarRange } from "@/hooks/useArrangementSession";
import { useArrangeBars } from "@/hooks/useArrangeBars";
import { useSectionDrag } from "@/hooks/useSectionDrag";
import { audioEngine } from "@/lib/audio/audio-engine";
import { getActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import {
  domElementToEditorKeyboardNode,
} from "@/lib/editor/editor-history-shortcut";
import {
  barFromBeat,
  defaultSectionInsertionColor,
  defaultSectionInsertionName,
  planSectionInsertion,
  sectionMatchingBarRange,
  sectionRange,
  type SectionInsertionPlan,
  type SectionResizeEdge,
} from "@composer/song/section-edit";
import { deleteBarsPieces, duplicateBarsPieces, moveBarsPieces } from "@composer/song/arrange-bars";
import { barFromLaneClientX } from "@/lib/editor/section-pointer";
import { bindSectionReorderOverlay } from "@/lib/editor/section-reorder-overlay";
import { sectionKeyAction } from "@/lib/editor/section-keyboard-shortcut";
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
} from "@composer/song";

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
  const beatsPerBar = barBeats(project.timeSignature);

  const handleAddSection = () => {
    const currentBar = barFromBeat(
      audioEngine.getCurrentBeat(),
      beatsPerBar,
      project.lengthBars,
    );
    insertSectionAtBar(currentBar);
  };

  return (
    <EditorButton
      editor="section-add"
      onClick={handleAddSection}
      title="Add a section at the playhead marker. Right-click the section lane to add at a specific bar."
      aria-label="Add section at playhead marker. Right-click the section lane to add at a specific bar."
    >
      <Plus size={12} />
      Section
    </EditorButton>
  );
}

export function SectionLane() {
  const { project, dispatch, insertSectionAtBar } = useSectionInsertion();
  const setSelectionBarRange = useSetSelectionBarRange();
  const { pixelsPerBeat } = useArrangementZoom();
  const beatsPerBar = barBeats(project.timeSignature);
  const totalWidth = barToPxZoom(project.lengthBars, beatsPerBar, pixelsPerBeat);
  const laneRef = useRef<HTMLDivElement>(null);
  const skipBlurCommitRef = useRef(false);
  const [editingSectionId, setEditingSectionId] = useState<SectionId | null>(null);
  const [editingName, setEditingName] = useState("");
  const pendingCreationRenameRef = useRef<Selection | null>(null);
  const [sectionMenuController] = useState(() =>
    createMenuController<SectionContextMenuPayload>(),
  );
  const skipMenuFinalFocusRef = useRef(false);
  const lastMenuTriggerRef = useRef<HTMLElement | null>(null);

  const arrangeBars = useArrangeBars();
  const moveSection = (section: Section, toBar: Bar) =>
    arrangeBars(moveBarsPieces(project, sectionRange(section), toBar));
  const duplicateSection = (section: Section) => {
    const { startBar, endBar } = section;
    arrangeBars(duplicateBarsPieces(project, sectionRange(section)), {
      startBar: endBar,
      endBar: endBar + (endBar - startBar),
    });
  };

  const overlayRef = useRef<HTMLDivElement>(null);
  const { dragPreview, reorderPreview, beginSectionDrag } = useSectionDrag({
    project,
    dispatch,
    pixelsPerBeat,
    beatsPerBar,
    editingSectionId,
    laneRef,
    onMoveSection: moveSection,
  });

  useLayoutEffect(() => {
    bindSectionReorderOverlay(overlayRef.current);
    return () => bindSectionReorderOverlay(null);
  }, []);

  const dropIndicatorBar = reorderPreview?.toBar ?? null;
  const dropIndicatorLeft =
    dropIndicatorBar == null
      ? null
      : barToPxZoom(dropIndicatorBar, beatsPerBar, pixelsPerBeat);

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

  const removeSection = (sectionId: SectionId) => {
    dispatch({ type: "REMOVE_SECTION", sectionId });
  };

  const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented) return;
    const selectedSection = sectionMatchingBarRange(
      project.sections,
      project.selection.barRange,
    );
    const action = sectionKeyAction({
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
    });
    if (!action || !selectedSection) return;
    event.preventDefault();
    if (action === "duplicate") duplicateSection(selectedSection);
    else removeSection(selectedSection.id);
  });

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const startRename = (section: Section) => {
    skipMenuFinalFocusRef.current = true;
    skipBlurCommitRef.current = false;
    pendingCreationRenameRef.current = null;
    setEditingSectionId(section.id);
    setEditingName(section.name);
  };

  const endRename = () => {
    pendingCreationRenameRef.current = null;
    setEditingSectionId(null);
    setEditingName("");
  };

  const commitRename = () => {
    if (!editingSectionId) return;
    dispatch({ type: "UPDATE_SECTION", sectionId: editingSectionId, name: editingName });
    skipBlurCommitRef.current = false;
    endRename();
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
    }
    endRename();
  };

  const handleAddSectionHere = (clickedBar: Bar) => {
    skipMenuFinalFocusRef.current = true;
    insertSectionAtBar(clickedBar);
  };

  const beginDrag = (
    event: React.PointerEvent<HTMLElement>,
    section: Section,
    mode: "reorder" | SectionResizeEdge,
  ) => {
    selectSection(section);
    sectionMenuController.close({ reason: "imperative" });
    beginSectionDrag(event, section, mode);
  };

  const handleSectionKeyDown = (
    event: React.KeyboardEvent<HTMLElement>,
    section: Section,
  ) => {
    if (
      !editingSectionId &&
      (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))
    ) {
      event.preventDefault();
      selectSection(section);
      skipMenuFinalFocusRef.current = false;
      lastMenuTriggerRef.current = event.currentTarget;
      void sectionMenuController.open({
        payload: { sectionId: section.id, clickedBar: section.startBar },
        anchor: event.currentTarget,
        focus: "first",
      });
      return;
    }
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
    const isKeyboardOrigin = event.clientX === 0 && event.clientY === 0;
    const anchor =
      isKeyboardOrigin && event.currentTarget instanceof HTMLElement
        ? event.currentTarget
        : { x: event.clientX, y: event.clientY };
    const clickedBar =
      isKeyboardOrigin && sectionId
        ? (project.sections.find((candidate) => candidate.id === sectionId)?.startBar ??
          1)
        : barFromContextEvent(event.clientX);
    skipMenuFinalFocusRef.current = false;
    lastMenuTriggerRef.current =
      sectionId && event.currentTarget instanceof HTMLElement
        ? event.currentTarget
        : null;
    void sectionMenuController.open({
      payload: { sectionId, clickedBar },
      anchor,
      focus: "first",
    });
  };

  return (
    <div
      ref={laneRef}
      className="editor-section-lane"
      style={{ "--section-lane-width": previewScaledCssPx(totalWidth) }}
      role="group"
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
        const isResizeDragging = dragPreview?.sectionId === section.id;
        const isReorderDragging = reorderPreview?.sectionId === section.id;
        const chipClassName = `editor-section-chip ${isSelected ? "is-selected" : ""} ${
          isResizeDragging ? "is-dragging" : ""
        } ${isReorderDragging ? "is-drag-source" : ""}`;
        const chipStyle = {
          "--section-left": previewScaledCssPx(left),
          "--section-width": previewScaledCssPx(width),
          "--section-color": section.color ?? "var(--color-uncolored-muted)",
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
              <RenameInput
                target="section"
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
                title={`${section.name}. Drag to move it with its music.`}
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
          // eslint-disable-next-line no-restricted-syntax -- dragged and resized on the timeline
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
      {dropIndicatorLeft != null && (
        <div
          className="editor-section-reorder-indicator"
          style={{ "--section-reorder-indicator-left": previewScaledCssPx(dropIndicatorLeft) }}
          aria-hidden
        />
      )}
      <SectionContextMenu
        controller={sectionMenuController}
        sections={project.sections}
        projectLengthBars={project.lengthBars}
        finalFocus={() =>
          skipMenuFinalFocusRef.current
            ? laneRef.current?.querySelector<HTMLElement>(
                ".editor-section-rename-input",
              )
            : lastMenuTriggerRef.current
        }
        onRename={startRename}
        onSetColor={(sectionId, color) =>
          dispatch({
            type: "UPDATE_SECTION",
            sectionId,
            color,
          })
        }
        onDuplicate={duplicateSection}
        onDeleteLabel={removeSection}
        onDeleteWithMusic={(section) =>
          arrangeBars(deleteBarsPieces(project, sectionRange(section)))
        }
        onAddSectionHere={handleAddSectionHere}
      />
      {typeof document !== "undefined" &&
        createPortal(
          <div
            ref={overlayRef}
            className="editor-section-reorder-overlay"
            hidden
            aria-hidden
          >
            <span data-reorder-overlay-label />
          </div>,
          document.body,
        )}
    </div>
  );
}
