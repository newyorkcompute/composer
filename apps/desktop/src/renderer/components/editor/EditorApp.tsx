"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { TransportBar } from "./TransportBar";
import { PianoRoll } from "./PianoRoll";
import { AudioEditor } from "./AudioEditor";
import { RightRail, type RightRailTab } from "./RightRail";
import { AppSettingsDialog } from "./AppSettingsDialog";
import { AddTrackMenu } from "./AddTrackMenu";
import { ArrangementEditControls } from "./ArrangementEditControls";
import { ZoomControls } from "./ZoomControls";
import { ArrangementGrid } from "./ArrangementGrid";
import { TrackDeviceRack } from "./TrackDeviceRack";
import { ArrangementZoomProvider } from "@/hooks/useArrangementZoom";
import { useProjectStore, useProjectStoreMeta } from "@/hooks/useProjectStore";
import { useArrangementClipCommands } from "@/hooks/useArrangementClipCommands";
import {
  ArrangementSessionProvider,
  ScopeRangeSyncProvider,
  useArrangementSession,
  useArrangementSessionProjectSync,
} from "@/hooks/useArrangementSession";
import { useClearTrackSelectionOnOutsideClick } from "@/hooks/useClearTrackSelectionOnOutsideClick";
import { useSpaceTransportShortcut } from "@/hooks/useSpaceTransportShortcut";
import { useRecording } from "@/hooks/useRecording";
import { useTrackKeyboardShortcuts } from "@/hooks/useTrackKeyboardShortcuts";
import { isBounceActive } from "@/lib/audio/bounce-lock";
import {
  domElementToSpaceTransportNode,
  shouldHandleRecordShortcutKey,
} from "@/lib/editor/space-transport-shortcut";
import { resolveBottomEditorKind } from "@/lib/editor/bottom-editor-kind";
import { resolveDeviceRackTrack } from "@/lib/editor/resolve-device-rack-track";
import {
  COMPOSER_LAYOUT_BREAKPOINT,
  COMPOSER_PANEL_DEFAULT_OPEN,
} from "@/lib/editor/panel-resize";
import { createSelectTrackSelection } from "@/lib/editor/track-list";
import {
  createEmptyAudioTrack,
  createEmptyMidiTrack,
  type TrackId,
} from "@/lib/project";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { ExternalPlanOpenRequest } from "@/hooks/useCompositionPlanEditorState";
import type { CompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import { useAudioInpaintTarget } from "@/hooks/useAudioInpaintTarget";
import { useAudioReferenceConditioningTarget } from "@/hooks/useAudioReferenceConditioningTarget";
import { useAudioStemSeparationTarget } from "@/hooks/useAudioStemSeparationTarget";
import { usePreviewActions, PreviewActionsProvider } from "@/hooks/PreviewActionsProvider";
import { useEditorMcpBridge } from "@/hooks/useEditorMcpBridge";
import { GlobalPreviewBanner } from "./GlobalPreviewBanner";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import { projectWindowTitle } from "@/lib/editor/project-window-title";
import { useActiveEditingSurface } from "@/hooks/useActiveEditingSurface";
import { useEditorFileImport } from "@/hooks/useEditorFileImport";
import { useEditorShell } from "@/hooks/useEditorShell";
import { cn } from "@/lib/utils";

function EditorAppInner() {
  const { project, store, dispatch } = useProjectStore();
  const windowTitle = projectWindowTitle(project.name);

  useEffect(() => {
    document.title = windowTitle;
    return () => {
      document.title = "Composer";
    };
  }, [windowTitle]);
  const { projectSessionReady } = useProjectStoreMeta();
  useArrangementSessionProjectSync();
  useClearTrackSelectionOnOutsideClick();
  useSpaceTransportShortcut();
  const { snapMode } = useArrangementSession();
  const clipCommands = useArrangementClipCommands();
  const [composerOpen, setComposerOpen] = useState(COMPOSER_PANEL_DEFAULT_OPEN);
  const [rightRailTab, setRightRailTab] = useState<RightRailTab>("composer");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [agentAvailabilityRefreshToken, setAgentAvailabilityRefreshToken] =
    useState(0);
  const [audioGenerationTarget, setAudioGenerationTarget] =
    useState<AudioGenerationTarget | null>(null);
  const {
    audioInpaintTarget,
    openAudioInpaintTarget,
    clearAudioInpaintTarget,
  } = useAudioInpaintTarget();
  const {
    audioReferenceConditioningTarget,
    openAudioReferenceConditioningTarget,
    clearAudioReferenceConditioningTarget,
  } = useAudioReferenceConditioningTarget();
  const {
    audioStemSeparationTarget,
    openAudioStemSeparationTarget,
    clearAudioStemSeparationTarget,
  } = useAudioStemSeparationTarget();
  useEditorMcpBridge({
    audioStemSeparationTarget,
    audioReferenceConditioningTarget,
  });
  const recording = useRecording();
  const [bottomEditorCollapsed, setBottomEditorCollapsed] = useState(true);
  const [deviceRackCollapsed, setDeviceRackCollapsed] = useState(false);
  const [planOpenRequest, setPlanOpenRequest] =
    useState<ExternalPlanOpenRequest | null>(null);
  const {
    applyPreview,
    rejectPreview,
    applyError,
    rejectError,
    isRejecting,
    controlsDisabled,
  } = usePreviewActions();
  const preview = store.preview;

  const openComposer = useCallback(() => {
    setComposerOpen(true);
    setRightRailTab("composer");
  }, []);

  const closeComposer = useCallback(() => {
    setComposerOpen(false);
  }, []);

  const toggleComposer = useCallback(() => {
    setComposerOpen((open) => !open);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isBounceActive()) return;
      if (
        !shouldHandleRecordShortcutKey({
          key: event.key,
          repeat: event.repeat,
          target: domElementToSpaceTransportNode(
            event.target instanceof Element ? event.target : null,
          ),
        })
      ) {
        return;
      }

      if (!recording.isRecording && !recording.canRecord) return;

      event.preventDefault();
      void recording.toggleRecording();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [recording]);

  useEffect(
    () =>
      window.composer.app.onMenuCommand((command) => {
        if (command === "settings") setSettingsOpen(true);
      }),
    [],
  );

  const {
    shellRef,
    pianoRollExpandedHeight,
    pianoRollSizeBounds,
    composerWidth,
    composerDesktopBounds,
    composerMobileHeight,
    composerMobileBounds,
    trackHeaderWidth,
    trackHeaderSizeBounds,
    pianoRollHeight,
    setPianoRollPanelHeight,
    setComposerPanelWidth,
    setComposerPanelMobileHeight,
    setTrackHeaderPanelWidth,
    previewPianoRollHeight,
    previewComposerPanelWidth,
    previewComposerPanelMobileHeight,
    previewTrackHeaderWidth,
    timelineScrollRef,
    clipScrollRef,
    trackScrollRef,
    revealSelectedTrack,
    handleClipScroll,
    handleTimelineScroll,
    pixelsPerBeat,
    trackRowHeight,
  } = useEditorShell({
    composerOpen,
    bottomEditorCollapsed,
    arrangementReady: projectSessionReady,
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
  const deviceRackTrack = useMemo(
    () => resolveDeviceRackTrack(project),
    [project],
  );
  const revealDeviceRack = useCallback(
    (trackId: TrackId) => {
      dispatch({
        type: "SET_SELECTION",
        selection: createSelectTrackSelection(trackId, project.selection.barRange),
      });
      setDeviceRackCollapsed(false);
    },
    [dispatch, project.selection.barRange],
  );
  const openTrackEditors = useCallback(() => {
    setBottomEditorCollapsed(false);
    setDeviceRackCollapsed(false);
  }, []);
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
      clearAudioInpaintTarget();
      clearAudioReferenceConditioningTarget();
      clearAudioStemSeparationTarget();
      setRightRailTab("composer");
      openComposer();
    },
    [clearAudioInpaintTarget, clearAudioReferenceConditioningTarget, clearAudioStemSeparationTarget, openComposer],
  );

  const handleOpenInpaintSelection = useCallback(
    (target: Parameters<typeof openAudioInpaintTarget>[0]) => {
      openAudioInpaintTarget(target);
      setAudioGenerationTarget(null);
      clearAudioReferenceConditioningTarget();
      clearAudioStemSeparationTarget();
      setRightRailTab("composer");
      openComposer();
    },
    [openAudioInpaintTarget, clearAudioReferenceConditioningTarget, clearAudioStemSeparationTarget, openComposer],
  );

  const handleOpenReferenceConditioning = useCallback(
    (target: Parameters<typeof openAudioReferenceConditioningTarget>[0]) => {
      openAudioReferenceConditioningTarget(target);
      setAudioGenerationTarget(null);
      clearAudioInpaintTarget();
      clearAudioStemSeparationTarget();
      setRightRailTab("composer");
      openComposer();
    },
    [
      clearAudioInpaintTarget,
      clearAudioStemSeparationTarget,
      openAudioReferenceConditioningTarget,
      openComposer,
    ],
  );

  const handleOpenStemSeparation = useCallback(
    (target: Parameters<typeof openAudioStemSeparationTarget>[0]) => {
      openAudioStemSeparationTarget(target);
      setAudioGenerationTarget(null);
      clearAudioInpaintTarget();
      clearAudioReferenceConditioningTarget();
      setRightRailTab("composer");
      openComposer();
    },
    [clearAudioInpaintTarget, clearAudioReferenceConditioningTarget, openAudioStemSeparationTarget, openComposer],
  );

  const handleAudioGenerationRangeChange = useCallback(
    (barRange: AudioGenerationTarget["barRange"]) => {
      setAudioGenerationTarget((current) =>
        current ? { ...current, barRange } : current,
      );
    },
    [],
  );

  const handleOpenCompositionPlan = useCallback(
    (clipId: string, plan: CompositionPlan) => {
      setPlanOpenRequest({ clipId, plan });
      setRightRailTab("composer");
      openComposer();
    },
    [openComposer],
  );

  const handlePlanOpenRequestHandled = useCallback(() => {
    setPlanOpenRequest(null);
  }, []);

  const handleOpenAiConfiguredChange = useCallback(() => {
    setAgentAvailabilityRefreshToken((token) => token + 1);
  }, []);

  return (
    <div
      ref={shellRef}
      className={
        composerOpen
          ? "editor-shell"
          : "editor-shell editor-shell-composer-collapsed"
      }
      style={{
        "--composer-panel-width": `${composerWidth}px`,
        "--composer-panel-mobile-height": `${composerMobileHeight}px`,
        "--piano-roll-height": `${pianoRollHeight}px`,
        "--track-header-width": `${trackHeaderWidth}px`,
      }}
      onDragEnter={handleFileDragEnter}
      onDragOver={handleFileDragOver}
      onDragLeave={handleFileDragLeave}
      onDrop={handleFileDrop}
    >
      <h1 className="sr-only">{windowTitle}</h1>
      {isFileDragOver && (
        <div className="editor-file-drop-overlay" aria-hidden>
          <div className="editor-file-drop-message">Drop MIDI, audio, or a library sample to import</div>
        </div>
      )}
      <TransportBar
        composerOpen={composerOpen}
        onComposerToggle={toggleComposer}
        recording={recording}
      />
      {preview ? (
        <GlobalPreviewBanner
          project={store.committed}
          preview={preview}
          isBusy={controlsDisabled}
          isRejecting={isRejecting}
          applyError={applyError}
          rejectError={rejectError}
          onSelectTake={(takeId) => dispatch({ type: "SET_ACTIVE_TAKE", takeId })}
          onApply={applyPreview}
          onReject={rejectPreview}
          onRevealComposer={openComposer}
        />
      ) : null}
      <main
        className="editor-main"
        data-active-editing-surface={visualActiveEditingSurface}
      >
        <div
          className={cn(
            "editor-arrangement-pane",
          )}
          aria-busy={projectSessionReady ? undefined : true}
          onPointerDownCapture={handleArrangementPanePointerDownCapture}
        >
          <div className="editor-toolbar-secondary">
            <AddTrackMenu
              importError={importError}
              onAddMidiTrack={handleAddMidiTrack}
              onAddAudioTrack={handleAddAudioTrack}
              onImportMidi={handleMidiImport}
              onImportAudio={handleAudioImport}
            />
            <div className="editor-toolbar-group editor-toolbar-group-edit" role="group" aria-label="Edit controls">
              <ArrangementEditControls commands={clipCommands} />
            </div>
            <div className="editor-toolbar-group editor-toolbar-group-zoom" role="group" aria-label="Zoom controls">
              <ZoomControls />
            </div>
          </div>

          {projectSessionReady ? (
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
              onOpenTrack={openTrackEditors}
              onRevealDeviceRack={revealDeviceRack}
              trackHeaderWidth={trackHeaderWidth}
              trackHeaderSizeBounds={trackHeaderSizeBounds}
              onTrackHeaderWidthPreview={previewTrackHeaderWidth}
              onTrackHeaderWidthChange={setTrackHeaderPanelWidth}
            />
          ) : (
            <div className="editor-arrangement-bootstrap" role="status">
              Opening project…
            </div>
          )}
        </div>

        {deviceRackTrack ? (
          <TrackDeviceRack
            track={deviceRackTrack}
            dispatch={dispatch}
            collapsed={deviceRackCollapsed}
            onCollapsedChange={setDeviceRackCollapsed}
          />
        ) : null}

        {!bottomEditorCollapsed &&
          (bottomEditorKind === "audio" ? (
            <AudioEditor
              collapsed={false}
              onCollapsedChange={setBottomEditorCollapsed}
              panelHeight={pianoRollExpandedHeight}
              onPanelHeightPreview={previewPianoRollHeight}
              onPanelHeightChange={setPianoRollPanelHeight}
              panelHeightBounds={pianoRollSizeBounds}
              onOpenInpaintSelection={handleOpenInpaintSelection}
              onOpenReferenceConditioning={handleOpenReferenceConditioning}
              onOpenStemSeparation={handleOpenStemSeparation}
              onOpenCompositionPlan={handleOpenCompositionPlan}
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
      </main>

      <RightRail
          open={composerOpen}
          onClose={closeComposer}
          tab={rightRailTab}
          onTabChange={setRightRailTab}
          audioTarget={audioGenerationTarget}
          audioInpaintTarget={audioInpaintTarget}
          audioReferenceConditioningTarget={audioReferenceConditioningTarget}
          audioStemSeparationTarget={audioStemSeparationTarget}
          onAudioTargetClear={() => setAudioGenerationTarget(null)}
          onAudioInpaintTargetClear={clearAudioInpaintTarget}
          onAudioReferenceConditioningTargetClear={clearAudioReferenceConditioningTarget}
          onAudioStemSeparationTargetClear={clearAudioStemSeparationTarget}
          planOpenRequest={planOpenRequest}
          onPlanOpenRequestHandled={handlePlanOpenRequestHandled}
          desktopWidth={composerWidth}
          onDesktopWidthPreview={previewComposerPanelWidth}
          onDesktopWidthChange={setComposerPanelWidth}
          desktopWidthBounds={composerDesktopBounds}
          mobileHeight={composerMobileHeight}
          onMobileHeightPreview={previewComposerPanelMobileHeight}
          onMobileHeightChange={setComposerPanelMobileHeight}
          mobileHeightBounds={composerMobileBounds}
          layoutBreakpoint={COMPOSER_LAYOUT_BREAKPOINT}
          onOpenSettings={() => setSettingsOpen(true)}
          agentAvailabilityRefreshToken={agentAvailabilityRefreshToken}
        />
      <AppSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        onOpenAiConfiguredChange={handleOpenAiConfiguredChange}
      />
    </div>
  );
}

export function EditorApp() {
  return (
    <ArrangementZoomProvider>
      <ArrangementSessionProvider>
        <ScopeRangeSyncProvider>
          <PreviewActionsProvider>
            <EditorAppInner />
          </PreviewActionsProvider>
        </ScopeRangeSyncProvider>
      </ArrangementSessionProvider>
    </ArrangementZoomProvider>
  );
}
