"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { TransportBar } from "./TransportBar";
import { PianoRoll } from "./PianoRoll";
import { AudioEditor } from "./AudioEditor";
import { ChatPanel } from "./ChatPanel";
import { AppSettingsDialog } from "./AppSettingsDialog";
import { EditorToolbarSecondary } from "./EditorToolbarSecondary";
import { FileDropOverlay } from "./FileDropOverlay";
import { ArrangementGrid } from "./ArrangementGrid";
import {
  ArrangementZoomProvider,
  useArrangementZoom,
} from "@/hooks/useArrangementZoom";
import { useProjectStore } from "@/hooks/useProjectStore";
import { useArrangementClipCommands } from "@/hooks/useArrangementClipCommands";
import {
  ArrangementSessionProvider,
  ScopeRangeSyncProvider,
  useArrangementSession,
  useArrangementSessionProjectSync,
} from "@/hooks/useArrangementSession";
import { useClearTrackSelectionOnOutsideClick } from "@/hooks/useClearTrackSelectionOnOutsideClick";
import { useSpaceTransportShortcut } from "@/hooks/useSpaceTransportShortcut";
import { useTrackKeyboardShortcuts } from "@/hooks/useTrackKeyboardShortcuts";
import { resolveBottomEditorKind } from "@/lib/editor/bottom-editor-kind";
import {
  COMPOSER_LAYOUT_BREAKPOINT,
  COMPOSER_PANEL_DEFAULT_OPEN,
} from "@/lib/editor/panel-resize";
import {
  createEmptyAudioTrack,
  createEmptyMidiTrack,
} from "@/lib/project";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import { useActiveEditingSurface } from "@/hooks/useActiveEditingSurface";
import { useEditorFileImport } from "@/hooks/useEditorFileImport";
import { useEditorArrangementScroll } from "@/hooks/useEditorArrangementScroll";
import { useEditorShellLayout } from "@/hooks/useEditorShellLayout";

function EditorAppInner() {
  const { project, dispatch } = useProjectStore();
  useArrangementSessionProjectSync();
  useClearTrackSelectionOnOutsideClick();
  useSpaceTransportShortcut();
  const { snapMode } = useArrangementSession();
  const clipCommands = useArrangementClipCommands();
  const { pixelsPerBeat, trackRowHeight } = useArrangementZoom();
  const [composerOpen, setComposerOpen] = useState(COMPOSER_PANEL_DEFAULT_OPEN);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [audioGenerationTarget, setAudioGenerationTarget] =
    useState<AudioGenerationTarget | null>(null);
  const rightRailOpen = composerOpen;
  const [bottomEditorCollapsed, setBottomEditorCollapsed] = useState(true);

  const openComposer = useCallback(() => {
    setComposerOpen(true);
  }, []);

  const closeComposer = useCallback(() => {
    setComposerOpen(false);
  }, []);

  const toggleComposer = useCallback(() => {
    setComposerOpen((open) => !open);
  }, []);

  useEffect(
    () =>
      window.composer.app.onMenuCommand((command) => {
        if (command === "settings") setSettingsOpen(true);
      }),
    [],
  );

  const {
    shellRef,
    viewport,
    pianoRollExpandedHeight,
    pianoRollSizeBounds,
    composerWidth,
    composerDesktopBounds,
    composerMobileHeight,
    composerMobileBounds,
    trackHeaderWidth,
    trackHeaderSizeBounds,
    shellStyle,
    setPianoRollPanelHeight,
    setComposerPanelWidth,
    setComposerPanelMobileHeight,
    setTrackHeaderPanelWidth,
    previewPianoRollHeight,
    previewComposerPanelWidth,
    previewComposerPanelMobileHeight,
    previewTrackHeaderWidth,
  } = useEditorShellLayout({ rightRailOpen, bottomEditorCollapsed });

  const {
    timelineScrollRef,
    clipScrollRef,
    trackScrollRef,
    revealSelectedTrack,
    handleClipScroll,
    handleTimelineScroll,
  } = useEditorArrangementScroll({
    rightRailOpen,
    composerWidth,
    trackHeaderWidth,
    viewportWidth: viewport.width,
  });

  const {
    importError,
    isFileDragOver,
    handleMidiImport,
    handleAudioImport,
    handleFileDragEnter,
    handleFileDragOver,
    handleFileDragLeave,
    handleFileDrop,
  } = useEditorFileImport({
    clipScrollRef,
    trackScrollRef,
    pixelsPerBeat,
    trackRowHeight,
    snapMode,
  });

  useTrackKeyboardShortcuts({ onTrackSelected: revealSelectedTrack });

  const bottomEditorKind = useMemo(
    () => resolveBottomEditorKind(project),
    [project],
  );
  const activeEditingSurface = useActiveEditingSurface();
  const visualActiveEditingSurface =
    bottomEditorKind === "audio" ? "arrangement" : activeEditingSurface;

  const handleArrangementPanePointerDownCapture = useCallback(() => {
    setActiveEditingSurface("arrangement");
  }, []);

  const handleAddMidiTrack = () => {
    const track = createEmptyMidiTrack(`MIDI ${project.tracks.filter((t) => t.kind === "midi").length + 1}`);
    dispatch({ type: "ADD_MIDI_TRACK", track });
    dispatch({
      type: "SET_SELECTION",
      selection: { ...project.selection, trackIds: [track.id], clipIds: [], noteIds: [] },
    });
  };

  const handleAddAudioTrack = () => {
    const track = createEmptyAudioTrack(
      `Audio ${project.tracks.filter((candidate) => candidate.kind === "audio").length + 1}`,
    );
    dispatch({ type: "ADD_AUDIO_TRACK", track });
    dispatch({
      type: "SET_SELECTION",
      selection: {
        ...project.selection,
        trackIds: [track.id],
        clipIds: [],
        noteIds: [],
      },
    });
  };

  /** "Generate audio here" now routes into the unified chat as attached context. */
  const handleOpenAudioGeneration = useCallback(
    (target: AudioGenerationTarget) => {
      setAudioGenerationTarget(target);
      openComposer();
    },
    [openComposer],
  );

  const handleAudioGenerationRangeChange = useCallback(
    (barRange: AudioGenerationTarget["barRange"]) => {
      setAudioGenerationTarget((current) =>
        current ? { ...current, barRange } : current,
      );
    },
    [],
  );

  return (
    <div
      ref={shellRef}
      className={
        composerOpen
          ? "editor-shell"
          : "editor-shell editor-shell-composer-collapsed"
      }
      style={shellStyle}
      onDragEnter={handleFileDragEnter}
      onDragOver={handleFileDragOver}
      onDragLeave={handleFileDragLeave}
      onDrop={handleFileDrop}
    >
      <FileDropOverlay visible={isFileDragOver} />
      <TransportBar
        composerOpen={composerOpen}
        onComposerToggle={toggleComposer}
      />
      <div
        className="editor-main"
        data-active-editing-surface={visualActiveEditingSurface}
      >
        <div
          className="editor-arrangement-pane"
          onPointerDownCapture={handleArrangementPanePointerDownCapture}
        >
          <EditorToolbarSecondary
            importError={importError}
            clipCommands={clipCommands}
            onAddMidiTrack={handleAddMidiTrack}
            onAddAudioTrack={handleAddAudioTrack}
            onImportMidi={handleMidiImport}
            onImportAudio={handleAudioImport}
          />

          <ArrangementGrid
            timelineScrollRef={timelineScrollRef}
            clipScrollRef={clipScrollRef}
            trackScrollRef={trackScrollRef}
            onTimelineScroll={handleTimelineScroll}
            onClipScroll={handleClipScroll}
            clipCommands={clipCommands}
            audioGenerationDraft={audioGenerationTarget}
            onAudioGenerationDraftRangeChange={handleAudioGenerationRangeChange}
            onGenerateAudioHere={handleOpenAudioGeneration}
            onClipOpen={() => setBottomEditorCollapsed(false)}
            onOpenTrack={() => setBottomEditorCollapsed(false)}
            trackHeaderWidth={trackHeaderWidth}
            trackHeaderSizeBounds={trackHeaderSizeBounds}
            onTrackHeaderWidthPreview={previewTrackHeaderWidth}
            onTrackHeaderWidthChange={setTrackHeaderPanelWidth}
          />
        </div>

        {!bottomEditorCollapsed &&
          (bottomEditorKind === "audio" ? (
            <AudioEditor
              collapsed={false}
              onCollapsedChange={setBottomEditorCollapsed}
              panelHeight={pianoRollExpandedHeight}
              onPanelHeightPreview={previewPianoRollHeight}
              onPanelHeightChange={setPianoRollPanelHeight}
              panelHeightBounds={pianoRollSizeBounds}
            />
          ) : (
            <PianoRoll
              collapsed={false}
              onCollapsedChange={setBottomEditorCollapsed}
              panelHeight={pianoRollExpandedHeight}
              onPanelHeightPreview={previewPianoRollHeight}
              onPanelHeightChange={setPianoRollPanelHeight}
              panelHeightBounds={pianoRollSizeBounds}
            />
          ))}
      </div>

      <ChatPanel
          open={composerOpen}
          onClose={closeComposer}
          audioTarget={audioGenerationTarget}
          onAudioTargetClear={() => setAudioGenerationTarget(null)}
          desktopWidth={composerWidth}
          onDesktopWidthPreview={previewComposerPanelWidth}
          onDesktopWidthChange={setComposerPanelWidth}
          desktopWidthBounds={composerDesktopBounds}
          mobileHeight={composerMobileHeight}
          onMobileHeightPreview={previewComposerPanelMobileHeight}
          onMobileHeightChange={setComposerPanelMobileHeight}
          mobileHeightBounds={composerMobileBounds}
          layoutBreakpoint={COMPOSER_LAYOUT_BREAKPOINT}
        />
      <AppSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
      />
    </div>
  );
}

export function EditorApp() {
  return (
    <ArrangementZoomProvider>
      <ArrangementSessionProvider>
        <ScopeRangeSyncProvider>
          <EditorAppInner />
        </ScopeRangeSyncProvider>
      </ArrangementSessionProvider>
    </ArrangementZoomProvider>
  );
}
