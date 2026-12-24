"use client";

import { useCallback, useEffect, useState } from "react";
import { SoftwareKeyboard } from "./SoftwareKeyboard";
import { TransportBar } from "./TransportBar";
import { DetailPanel } from "./DetailPanel";
import { RightRail } from "./RightRail";
import { LoopBrowserPanel } from "./LoopBrowserPanel";
import { PanelResizeSeparator } from "./PanelResizeSeparator";
import { AppSettingsDialog, type SettingsPageId } from "./AppSettingsDialog";
import { ImportNotice } from "./ImportNotice";
import { AddTrackMenu } from "./AddTrackMenu";
import { GroupTracksDialog } from "./GroupTracksDialog";
import { MasterVolume } from "./MasterVolume";
import { SnapMenu } from "./SnapMenu";
import { ZoomControls } from "./ZoomControls";
import { ArrangementGrid } from "./ArrangementGrid";
import { ArrangementZoomProvider } from "@/hooks/useArrangementZoom";
import { useProjectStore, useProjectStoreMeta } from "@/hooks/useProjectStore";
import { useAudioClipEdits } from "@/hooks/useAudioClipEdits";
import { useArrangementClipCommands } from "@/hooks/useArrangementClipCommands";
import {
  ArrangementSessionProvider,
  ScopeRangeSyncProvider,
  useArrangementSession,
  useArrangementSessionProjectSync,
} from "@/hooks/useArrangementSession";
import { useClearTrackSelectionOnOutsideClick } from "@/hooks/useClearTrackSelectionOnOutsideClick";
import { useSpaceTransportShortcut } from "@/hooks/useSpaceTransportShortcut";
import { useSoftwareKeyboard } from "@/hooks/useSoftwareKeyboard";
import { useMidiKeyboard } from "@/hooks/useMidiKeyboard";
import { useRecording } from "@/hooks/useRecording";
import { useTrackKeyboardShortcuts } from "@/hooks/useTrackKeyboardShortcuts";
import { isBounceActive } from "@/lib/audio/bounce-lock";
import {
  domElementToSpaceTransportNode,
  shouldHandleRecordShortcutKey,
} from "@/lib/editor/space-transport-shortcut";
import { detailAccentColor } from "@/lib/editor/track-accent-color";
import {
  COMPOSER_LAYOUT_BREAKPOINT,
  COMPOSER_PANEL_DEFAULT_OPEN,
} from "@/lib/editor/panel-resize";
import {
  createEmptyAudioTrack,
  createEmptyMidiTrack,
  createSharedEffect,
  nextNumberedTrackName,
} from "@/lib/project";
import { TRY_AGAIN_REQUEST, type ChatRequest } from "@/lib/agent/chat-request";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { ExternalPlanOpenRequest } from "@/hooks/useCompositionPlanEditorState";
import { MASTER_CHANNEL_ID } from "@composer/desktop/shared/mix-channels";
import type { CompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import { useClipTarget } from "@/hooks/useClipTarget";
import { reconcileAudioInpaintTarget } from "@/lib/music/audio-inpaint-target";
import { reconcileAudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-target";
import { reconcileAudioStemSeparationTarget } from "@/lib/music/audio-stem-separation-target";
import { shouldAutoApplyAudio } from "@/lib/project/preview-apply";
import { usePreviewActions, PreviewActionsProvider } from "@/hooks/PreviewActionsProvider";
import { useEditorMcpBridge } from "@/hooks/useEditorMcpBridge";
import { GlobalPreviewBanner } from "./GlobalPreviewBanner";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import { projectWindowTitle } from "@/lib/editor/project-window-title";
import { useDetailPanel } from "@/hooks/useDetailPanel";
import { useTrackGroupDialog } from "@/hooks/useTrackGroupDialog";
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
  const {
    projectSessionReady,
    browserOpen: projectBrowserOpen,
    setBrowserOpen,
  } = useProjectStoreMeta();
  // Until the session is known, a sidebar shown now could close again at once.
  const browserOpen = projectSessionReady && projectBrowserOpen;
  useArrangementSessionProjectSync();
  useClearTrackSelectionOnOutsideClick();
  useSpaceTransportShortcut();
  const { snapMode } = useArrangementSession();
  const clipCommands = useArrangementClipCommands();
  const audioClipEdits = useAudioClipEdits();
  const [composerOpen, setComposerOpen] = useState(COMPOSER_PANEL_DEFAULT_OPEN);
  const [settings, setSettings] = useState<{ open: boolean; page: SettingsPageId }>({
    open: false,
    page: "general",
  });
  const [agentAvailabilityRefreshToken, setAgentAvailabilityRefreshToken] =
    useState(0);
  const [audioGenerationTarget, setAudioGenerationTarget] =
    useState<AudioGenerationTarget | null>(null);
  const {
    target: audioInpaintTarget,
    openTarget: openAudioInpaintTarget,
    clearTarget: clearAudioInpaintTarget,
  } = useClipTarget(reconcileAudioInpaintTarget);
  const {
    target: audioReferenceConditioningTarget,
    openTarget: openAudioReferenceConditioningTarget,
    clearTarget: clearAudioReferenceConditioningTarget,
  } = useClipTarget(reconcileAudioReferenceConditioningTarget);
  const {
    target: audioStemSeparationTarget,
    openTarget: openAudioStemSeparationTarget,
    clearTarget: clearAudioStemSeparationTarget,
  } = useClipTarget(reconcileAudioStemSeparationTarget);
  useEditorMcpBridge({
    audioStemSeparationTarget,
    audioReferenceConditioningTarget,
  });
  const softwareKeyboard = useSoftwareKeyboard();
  const recording = useRecording({ prefersMidi: softwareKeyboard.open });
  useMidiKeyboard(project);
  const detail = useDetailPanel(project, dispatch);
  const groupDialog = useTrackGroupDialog(project, dispatch, detail.openChannelDevices);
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
  const preview = shouldAutoApplyAudio(store) ? null : store.preview;

  const openKeySettings = useCallback(() => {
    setSettings({ open: true, page: "keys" });
  }, []);

  const clearAudioGenerationTarget = useCallback(() => {
    setAudioGenerationTarget(null);
  }, []);

  const openComposer = useCallback(() => {
    setComposerOpen(true);
  }, []);

  const closeComposer = useCallback(() => {
    setComposerOpen(false);
  }, []);

  const toggleComposer = useCallback(() => {
    setComposerOpen((open) => !open);
  }, []);

  const toggleBrowser = useCallback(() => {
    setBrowserOpen(!browserOpen);
  }, [browserOpen, setBrowserOpen]);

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
        if (command === "settings") setSettings({ open: true, page: "general" });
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
    browserWidth,
    browserDesktopBounds,
    trackHeaderWidth,
    trackHeaderSizeBounds,
    pianoRollHeight,
    setPianoRollPanelHeight,
    setComposerPanelWidth,
    setComposerPanelMobileHeight,
    setBrowserPanelWidth,
    setTrackHeaderPanelWidth,
    previewPianoRollHeight,
    previewComposerPanelWidth,
    previewComposerPanelMobileHeight,
    previewBrowserPanelWidth,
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
    browserOpen,
    bottomEditorCollapsed: detail.collapsed,
    arrangementReady: projectSessionReady,
  });

  const {
    importNotice,
    dismissImportReport,
    showExternalDropOverlay,
    dropGuide,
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

  const handleArrangementPanePointerDownCapture = useCallback(() => {
    setActiveEditingSurface("arrangement");
  }, []);

  const handleAddMidiTrack = () => {
    const track = createEmptyMidiTrack(nextNumberedTrackName(project.tracks, "midi"));
    dispatch({ type: "ADD_MIDI_TRACK", track });
    dispatch({
      type: "SET_SELECTION",
      selection: { ...project.selection, trackIds: [track.id], clipIds: [], noteIds: [] },
    });
  };

  const handleAddAudioTrack = () => {
    const track = createEmptyAudioTrack(nextNumberedTrackName(project.tracks, "audio"));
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

  const handleAddSharedEffect = (type: Parameters<typeof createSharedEffect>[0]) => {
    const effect = createSharedEffect(type, project.sharedEffects);
    dispatch({ type: "ADD_SHARED_EFFECT", effect });
    detail.openChannelDevices(effect.id);
  };

  /** "Generate audio here" now routes into the unified chat as attached context. */
  const handleOpenAudioGeneration = useCallback(
    (target: AudioGenerationTarget) => {
      setAudioGenerationTarget(target);
      clearAudioInpaintTarget();
      clearAudioReferenceConditioningTarget();
      clearAudioStemSeparationTarget();
      openComposer();
    },
    [clearAudioInpaintTarget, clearAudioReferenceConditioningTarget, clearAudioStemSeparationTarget, openComposer],
  );

  const [chatRequest, setChatRequest] = useState<ChatRequest | null>(null);
  const handleChatRequestHandled = useCallback(() => setChatRequest(null), []);

  /** The selected clip goes with the message, so the chat knows what to redo. */
  const handleChatRequest = useCallback((request: ChatRequest) => {
    setAudioGenerationTarget(null);
    clearAudioInpaintTarget();
    clearAudioReferenceConditioningTarget();
    clearAudioStemSeparationTarget();
    setChatRequest(request);
    openComposer();
  }, [clearAudioInpaintTarget, clearAudioReferenceConditioningTarget, clearAudioStemSeparationTarget, openComposer]);

  const handleTryAgain = useCallback(
    () => handleChatRequest(TRY_AGAIN_REQUEST),
    [handleChatRequest],
  );

  const handleOpenInpaintSelection = useCallback(
    (target: Parameters<typeof openAudioInpaintTarget>[0]) => {
      openAudioInpaintTarget(target);
      setAudioGenerationTarget(null);
      clearAudioReferenceConditioningTarget();
      clearAudioStemSeparationTarget();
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
      openComposer();
    },
    [openComposer],
  );

  const handlePlanOpenRequestHandled = useCallback(() => {
    setPlanOpenRequest(null);
  }, []);

  const handleChatSettingsChange = useCallback(() => {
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
        "--browser-panel-width": `${browserWidth}px`,
        "--piano-roll-height": `${pianoRollHeight}px`,
        "--track-header-width": `${trackHeaderWidth}px`,
      }}
      onDragEnter={handleFileDragEnter}
      onDragOver={handleFileDragOver}
      onDragLeave={handleFileDragLeave}
      onDrop={handleFileDrop}
    >
      {showExternalDropOverlay && (
        <div className="editor-file-drop-overlay" aria-hidden>
          <div className="editor-file-drop-message">Drop audio or MIDI to import</div>
        </div>
      )}
      <TransportBar
        composerOpen={composerOpen}
        onComposerToggle={toggleComposer}
        browserOpen={browserOpen}
        onBrowserToggle={toggleBrowser}
        recording={recording}
        keyboardOpen={softwareKeyboard.open}
        onKeyboardToggle={softwareKeyboard.toggle}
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
        data-active-editing-surface={detail.editingSurface}
        style={{ "--track-accent": detailAccentColor(project, detail) }}
      >
        <div
          className={cn(
            "editor-arrangement-pane",
          )}
          aria-busy={projectSessionReady ? undefined : true}
          onPointerDownCapture={handleArrangementPanePointerDownCapture}
        >
          <div className="editor-arrangement-workspace">
            <ImportNotice notice={importNotice} onDismiss={dismissImportReport} />
            <aside
              className="editor-browser"
              data-state={browserOpen ? "open" : "closed"}
              aria-label="Browser"
              aria-hidden={!browserOpen}
              inert={!browserOpen ? true : undefined}
            >
              <LoopBrowserPanel active={browserOpen} />
            </aside>
            <PanelResizeSeparator
              orientation="vertical"
              edge="end"
              value={browserWidth}
              min={browserDesktopBounds.min}
              max={browserDesktopBounds.max}
              defaultValue={browserDesktopBounds.default}
              onChange={previewBrowserPanelWidth}
              onCommit={setBrowserPanelWidth}
              className="editor-resize-handle-browser"
              label="Resize browser. Drag right to widen, left to narrow. Double-click to reset."
              hidden={!browserOpen}
            />
            {projectSessionReady ? (
              <ArrangementGrid
                toolbar={
                  <>
                    <AddTrackMenu
                      onAddMidiTrack={handleAddMidiTrack}
                      onAddAudioTrack={handleAddAudioTrack}
                      onImportMidi={handleMidiImport}
                      onImportAudio={handleAudioImport}
                      hasTracks={project.tracks.length > 0}
                      onAddSharedEffect={handleAddSharedEffect}
                      onGroupTracks={groupDialog.newGroup}
                    />
                    <SnapMenu />
                  </>
                }
                footer={
                  <>
                    <MasterVolume onOpenDevices={() => detail.openChannelDevices(MASTER_CHANNEL_ID)} />
                    {audioClipEdits.status && (
                      <span className="editor-arrangement-problem" role="status">
                        {audioClipEdits.status}
                      </span>
                    )}
                    <ZoomControls />
                  </>
                }
                timelineScrollRef={timelineScrollRef}
                clipScrollRef={clipScrollRef}
                trackScrollRef={trackScrollRef}
                onTimelineScroll={handleTimelineScroll}
                onClipScroll={handleClipScroll}
                clipCommands={clipCommands}
                audioClipEdits={audioClipEdits}
                audioGenerationDraft={audioGenerationTarget}
                onAudioGenerationDraftRangeChange={handleAudioGenerationRangeChange}
                onGenerateAudioHere={handleOpenAudioGeneration}
                onClipOpen={detail.openClipEditor}
                onChatRequest={handleChatRequest}
                onOpenTrack={detail.openClipEditor}
                onOpenDevices={detail.openDevices}
                onOpenChannel={detail.openChannelDevices}
                trackHeaderWidth={trackHeaderWidth}
                trackHeaderSizeBounds={trackHeaderSizeBounds}
                onTrackHeaderWidthPreview={previewTrackHeaderWidth}
                onTrackHeaderWidthChange={setTrackHeaderPanelWidth}
                dropGuide={dropGuide}
                onImportAudio={handleAudioImport}
              />
            ) : (
              <div className="editor-arrangement-bootstrap" role="status">
                Opening project…
              </div>
            )}
          </div>
        </div>

        {!detail.collapsed && (
          <DetailPanel
            project={project}
            track={detail.track}
            mixChannel={detail.mixChannel}
            view={detail.view}
            onViewChange={detail.setView}
            onEditGroup={groupDialog.editGroup}
            dispatch={dispatch}
            onCollapsedChange={detail.setCollapsed}
            panelHeight={pianoRollExpandedHeight}
            onPanelHeightPreview={previewPianoRollHeight}
            onPanelHeightChange={setPianoRollPanelHeight}
            panelHeightBounds={pianoRollSizeBounds}
            clipEdits={audioClipEdits}
            onTryAgain={handleTryAgain}
            onOpenInpaintSelection={handleOpenInpaintSelection}
            onOpenReferenceConditioning={handleOpenReferenceConditioning}
            onOpenStemSeparation={handleOpenStemSeparation}
            onOpenCompositionPlan={handleOpenCompositionPlan}
          />
        )}
        {softwareKeyboard.open && (
          <SoftwareKeyboard keyboard={softwareKeyboard} onAddMidiTrack={handleAddMidiTrack} />
        )}
      </main>

      <RightRail
          open={composerOpen}
          onClose={closeComposer}
          audioTarget={audioGenerationTarget}
          audioInpaintTarget={audioInpaintTarget}
          audioReferenceConditioningTarget={audioReferenceConditioningTarget}
          audioStemSeparationTarget={audioStemSeparationTarget}
          onAudioTargetClear={clearAudioGenerationTarget}
          onAudioInpaintTargetClear={clearAudioInpaintTarget}
          onAudioReferenceConditioningTargetClear={clearAudioReferenceConditioningTarget}
          onAudioStemSeparationTargetClear={clearAudioStemSeparationTarget}
          chatRequest={chatRequest}
          onChatRequestHandled={handleChatRequestHandled}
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
          onOpenSettings={openKeySettings}
          agentAvailabilityRefreshToken={agentAvailabilityRefreshToken}
        />
      <GroupTracksDialog {...groupDialog.dialogProps} />
      <AppSettingsDialog
        open={settings.open}
        initialPage={settings.page}
        onOpenChange={(open) => setSettings((current) => ({ ...current, open }))}
        onChatSettingsChange={handleChatSettingsChange}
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
