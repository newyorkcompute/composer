"use client";

import { useCallback, useEffect, useState } from "react";
import { PlayingPanel } from "./PlayingPanel";
import { TransportBar } from "./TransportBar";
import { DetailPanel } from "./DetailPanel";
import { RightRail } from "./RightRail";
import { BrowserPanel } from "./BrowserPanel";
import { PanelResizeSeparator } from "./PanelResizeSeparator";
import { Toaster } from "@composer/ui/components/toast";
import { FeedbackDialog } from "./FeedbackDialog";
import { Welcome } from "./welcome/Welcome";
import { AppSettingsDialog, type SettingsPageId } from "./AppSettingsDialog";
import { AddTrackMenu } from "./AddTrackMenu";
import { GroupTracksDialog } from "./GroupTracksDialog";
import { MasterVolume } from "./MasterVolume";
import { MixerButton } from "./mixer/MixerButton";
import { ProfileMenu } from "./ProfileMenu";
import { SnapMenu } from "./SnapMenu";
import { WhatsNewCard, WhatsNewLine } from "./WhatsNew";
import { ZoomControls } from "./ZoomControls";
import { ArrangementGrid } from "./ArrangementGrid";
import { ArrangementZoomProvider } from "@/hooks/useArrangementZoom";
import { useProfile } from "@/hooks/useProfile";
import { useUpdateNews } from "@/hooks/useUpdateNews";
import { useProjectStore, useProjectStoreMeta } from "@/hooks/useProjectStore";
import { useAudioClipEdits } from "@/hooks/useAudioClipEdits";
import { TrackSampleLoaderContext } from "@/hooks/useTrackSampleLoader";
import { useArrangementClipCommands } from "@/hooks/useArrangementClipCommands";
import {
  ArrangementSessionProvider,
  ScopeRangeSyncProvider,
  useArrangementSession,
  useArrangementSessionProjectSync,
} from "@/hooks/useArrangementSession";
import { useClearTrackSelectionOnOutsideClick } from "@/hooks/useClearTrackSelectionOnOutsideClick";
import { useChatShortcut } from "@/hooks/useChatShortcut";
import { useDrumPads } from "@/hooks/useDrumPads";
import { useSoftwareKeyboard } from "@/hooks/useSoftwareKeyboard";
import { useStepRecording } from "@/hooks/useStepRecording";
import { useMidiKeyboard } from "@/hooks/useMidiKeyboard";
import { usePluginChanges } from "@/hooks/useTrackPlugins";
import { useRecording } from "@/hooks/useRecording";
import { useTrackKeyboardShortcuts } from "@/hooks/useTrackKeyboardShortcuts";
import { detailAccentColor } from "@/lib/editor/track-accent-color";
import { rememberChatOpen, wasChatOpen } from "@/lib/editor/chat-open";
import {
  createEmptyAudioTrack,
  createEmptyMidiTrack,
  createSharedEffect,
  nextNumberedTrackName,
} from "@composer/song";
import { FOCUS_CHAT_REQUEST, type ChatRequest } from "@/lib/agent/chat-request";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { ExternalPlanOpenRequest } from "@/hooks/useCompositionPlanEditorState";
import { MASTER_CHANNEL_ID } from "@composer/song/mix-channels";
import type { CompositionPlan } from "@composer/song/composition-plan";
import { useClipTarget } from "@/hooks/useClipTarget";
import {
  reconcileAudioInpaintTarget,
  reconcileAudioReferenceConditioningTarget,
} from "@/lib/music/audio-inpaint-target";
import { useCommitStagedEdits } from "@/hooks/useCommitStagedEdits";
import { StemProgressStatus } from "./StemProgressStatus";
import { useEditorMcpBridge } from "@/hooks/useEditorMcpBridge";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import { projectWindowTitle } from "@/lib/editor/project-window-title";
import { useDetailPanel } from "@/hooks/useDetailPanel";
import { useTrackGroupDialog } from "@/hooks/useTrackGroupDialog";
import { useEditorFileImport } from "@/hooks/useEditorFileImport";
import { useEditorShell } from "@/hooks/useEditorShell";
import { useJoinAndBounce } from "@/hooks/useJoinAndBounce";

function EditorAppInner() {
  const { project, dispatch } = useProjectStore();
  const windowTitle = projectWindowTitle(project.name);

  useEffect(() => {
    document.title = windowTitle;
    return () => {
      document.title = "Composer";
    };
  }, [windowTitle]);
  const {
    projectSessionReady,
    viewState,
    updateViewState,
  } = useProjectStoreMeta();
  const news = useUpdateNews();
  const { card: newsCard } = news;
  useArrangementSessionProjectSync();
  useCommitStagedEdits();
  useClearTrackSelectionOnOutsideClick();
  const { snapMode, moveCycleWithBars } = useArrangementSession();
  const { joinClips, bounceTrack, status: joinAndBounceStatus } = useJoinAndBounce();
  const clipCommands = useArrangementClipCommands(joinClips);
  const audioClipEdits = useAudioClipEdits();
  const [composerOpen, setComposerOpen] = useState(wasChatOpen);
  useEffect(() => rememberChatOpen(composerOpen), [composerOpen]);
  const [settings, setSettings] = useState<{ open: boolean; page: SettingsPageId }>({
    open: false,
    page: "general",
  });
  const [feedbackOpen, setFeedbackOpen] = useState(false);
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
  useEditorMcpBridge({
    audioReferenceConditioningTarget,
    moveCycleWithBars,
  });
  const detail = useDetailPanel(project, dispatch);
  const { drums, showsSteps, stepClipId } = useDrumPads(project, detail);
  const softwareKeyboard = useSoftwareKeyboard(drums?.pads);
  const stepRecording = useStepRecording(stepClipId, detail.chosenSwing);
  const recording = useRecording({ prefersMidi: softwareKeyboard.open, stepRecording });
  useMidiKeyboard(project);
  usePluginChanges(dispatch);
  const groupDialog = useTrackGroupDialog(project, dispatch, detail.openChannelDevices);
  const [planOpenRequest, setPlanOpenRequest] =
    useState<ExternalPlanOpenRequest | null>(null);
  const openKeySettings = useCallback(() => {
    setSettings({ open: true, page: "keys" });
  }, []);

  const openSettings = useCallback(() => {
    setSettings({ open: true, page: "general" });
  }, []);

  const openFeedback = useCallback(() => {
    setFeedbackOpen(true);
  }, []);

  const profile = useProfile();
  const profileMenuProps = {
    profile,
    onOpenSettings: openSettings,
    onShowNews: () => void newsCard.open(),
    onSendFeedback: openFeedback,
  };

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

  useEffect(
    () =>
      window.composer.app.onMenuCommand((command) => {
        if (command === "settings") setSettings({ open: true, page: "general" });
        if (command === "shortcuts") setSettings({ open: true, page: "shortcuts" });
        if (command === "feedback") setFeedbackOpen(true);
        if (command === "whatsNew") void newsCard.open();
      }),
    [newsCard],
  );

  const {
    shellRef,
    browserOpen,
    fitsBothSidePanels,
    pianoRollExpandedHeight,
    pianoRollSizeBounds,
    composerWidth,
    composerDesktopBounds,
    browserWidth,
    browserDesktopBounds,
    trackHeaderWidth,
    trackHeaderSizeBounds,
    pianoRollHeight,
    setPianoRollPanelHeight,
    setComposerPanelWidth,
    setBrowserPanelWidth,
    setTrackHeaderPanelWidth,
    previewPianoRollHeight,
    previewComposerPanelWidth,
    previewBrowserPanelWidth,
    previewTrackHeaderWidth,
    timelineScrollRef,
    clipScrollRef,
    trackScrollRef,
    revealSelectedTrack,
    handleClipScroll,
    handleTimelineScroll,
    fitSong,
    pixelsPerBeat,
    trackRowHeight,
  } = useEditorShell({
    composerOpen,
    // Until the session is known, a sidebar shown now could close again at once.
    browserOpen: projectSessionReady && viewState.browserOpen,
    bottomPanel: detail.collapsed ? null : detail.view,
    arrangementReady: projectSessionReady,
  });

  const toggleBrowser = useCallback(() => {
    updateViewState({ browserOpen: !browserOpen });
    if (!browserOpen && !fitsBothSidePanels) setComposerOpen(false);
  }, [browserOpen, fitsBothSidePanels, updateViewState]);

  const {
    showExternalDropOverlay,
    dropGuide,
    handleMidiImport,
    handleAudioImport,
    handleLoadTrackSample,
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
      openComposer();
    },
    [clearAudioInpaintTarget, clearAudioReferenceConditioningTarget, openComposer],
  );

  const [chatRequest, setChatRequest] = useState<ChatRequest | null>(null);
  const handleChatRequestHandled = useCallback(() => setChatRequest(null), []);

  /** The selected clip goes with the message, so the chat knows what to redo. */
  const handleChatRequest = useCallback((request: ChatRequest) => {
    setAudioGenerationTarget(null);
    clearAudioInpaintTarget();
    clearAudioReferenceConditioningTarget();
    setChatRequest(request);
    openComposer();
  }, [clearAudioInpaintTarget, clearAudioReferenceConditioningTarget, openComposer]);

  useChatShortcut({
    isOpen: composerOpen,
    onOpen: () => {
      openComposer();
      setChatRequest(FOCUS_CHAT_REQUEST);
    },
    onClose: closeComposer,
  });

  const handleOpenInpaintSelection = useCallback(
    (target: Parameters<typeof openAudioInpaintTarget>[0]) => {
      openAudioInpaintTarget(target);
      setAudioGenerationTarget(null);
      clearAudioReferenceConditioningTarget();
      openComposer();
    },
    [openAudioInpaintTarget, clearAudioReferenceConditioningTarget, openComposer],
  );

  const handleOpenReferenceConditioning = useCallback(
    (target: Parameters<typeof openAudioReferenceConditioningTarget>[0]) => {
      openAudioReferenceConditioningTarget(target);
      setAudioGenerationTarget(null);
      clearAudioInpaintTarget();
      openComposer();
    },
    [
      clearAudioInpaintTarget,
      openAudioReferenceConditioningTarget,
      openComposer,
    ],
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

  const playingPanel = {
    project,
    keyboard: softwareKeyboard,
    drums,
    showsSteps,
    onAddMidiTrack: handleAddMidiTrack,
    dispatch,
  };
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
        hasNews={projectSessionReady && news.isUnseen}
        recording={recording}
        keyboardOpen={softwareKeyboard.open}
        onKeyboardToggle={softwareKeyboard.toggle}
        keyboardHasPads={drums !== null}
        onMixerToggle={detail.toggleMixer}
      />
      <TrackSampleLoaderContext value={handleLoadTrackSample}>
        <main
          className="editor-main"
          data-active-editing-surface={detail.editingSurface}
        >
          <div
            className="editor-arrangement-pane"
            aria-busy={projectSessionReady ? undefined : true}
            onPointerDownCapture={handleArrangementPanePointerDownCapture}
          >
            <div className="editor-arrangement-workspace">
              <aside
                className="editor-browser"
                data-state={browserOpen ? "open" : "closed"}
                aria-label="Browser"
                aria-hidden={!browserOpen}
                inert={!browserOpen ? true : undefined}
              >
                <BrowserPanel active={browserOpen} />
                <WhatsNewLine news={news} />
                <div className="editor-browser-profile">
                  <ProfileMenu {...profileMenuProps} />
                </div>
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
                      <div className="editor-footer-profile">
                        <ProfileMenu {...profileMenuProps} compact />
                      </div>
                      <MasterVolume
                        onOpenDevices={() => detail.openChannelDevices(MASTER_CHANNEL_ID)}
                        onFadeOut={fitSong}
                      />
                      <MixerButton
                        open={!detail.collapsed && detail.view === "mixer"}
                        onToggle={detail.toggleMixer}
                      />
                      {[joinAndBounceStatus, audioClipEdits.status].map(
                        (status) =>
                          status && (
                            <span key={status} className="editor-arrangement-problem" role="status">
                              {status}
                            </span>
                          ),
                      )}
                      <StemProgressStatus />
                      <ZoomControls onFitSong={fitSong} />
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
                  onBounceTrack={bounceTrack}
                  trackHeaderWidth={trackHeaderWidth}
                  trackHeaderSizeBounds={trackHeaderSizeBounds}
                  onTrackHeaderWidthPreview={previewTrackHeaderWidth}
                  onTrackHeaderWidthChange={setTrackHeaderPanelWidth}
                  dropGuide={dropGuide}
                  isEmpty={project.tracks.length === 0}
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
            // Not on <main>, where every new selection would give the whole arrangement new styles.
            <div className="contents" style={{ "--track-accent": detailAccentColor(project, detail) }}>
              <DetailPanel
                project={project}
                track={detail.track}
                mixChannel={detail.mixChannel}
                view={detail.view}
                onViewChange={detail.setView}
                drumView={detail.drumView}
                onDrumViewChange={detail.setDrumView}
                chosenSwing={detail.chosenSwing}
                onSwingChosen={detail.setChosenSwing}
                drumPads={<PlayingPanel {...playingPanel} place="beside-steps" />}
                onEditGroup={groupDialog.editGroup}
                onSelectChannel={detail.selectChannel}
                onOpenChannel={detail.openChannelDevices}
                dispatch={dispatch}
                onCollapsedChange={detail.setCollapsed}
                panelHeight={pianoRollExpandedHeight}
                onPanelHeightPreview={previewPianoRollHeight}
                onPanelHeightChange={setPianoRollPanelHeight}
                panelHeightBounds={pianoRollSizeBounds}
                clipEdits={audioClipEdits}
                onChatRequest={handleChatRequest}
                onOpenInpaintSelection={handleOpenInpaintSelection}
                onOpenReferenceConditioning={handleOpenReferenceConditioning}
                onOpenCompositionPlan={handleOpenCompositionPlan}
              />
            </div>
          )}
          <PlayingPanel {...playingPanel} place="bottom" />
        </main>
      </TrackSampleLoaderContext>

      <RightRail
          open={composerOpen}
          onClose={closeComposer}
          audioTarget={audioGenerationTarget}
          audioInpaintTarget={audioInpaintTarget}
          audioReferenceConditioningTarget={audioReferenceConditioningTarget}
          onAudioTargetClear={clearAudioGenerationTarget}
          onAudioInpaintTargetClear={clearAudioInpaintTarget}
          onAudioReferenceConditioningTargetClear={clearAudioReferenceConditioningTarget}
          chatRequest={chatRequest}
          onChatRequestHandled={handleChatRequestHandled}
          planOpenRequest={planOpenRequest}
          onPlanOpenRequestHandled={handlePlanOpenRequestHandled}
          moveCycleWithBars={moveCycleWithBars}
          desktopWidth={composerWidth}
          onDesktopWidthPreview={previewComposerPanelWidth}
          onDesktopWidthChange={setComposerPanelWidth}
          desktopWidthBounds={composerDesktopBounds}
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
      <WhatsNewCard news={news} browserOpen={browserOpen} />
      <FeedbackDialog open={feedbackOpen} onOpenChange={setFeedbackOpen} />
      {projectSessionReady && (
        <Welcome isSongEmpty={project.tracks.length === 0} onFirstClose={openComposer} />
      )}
      <Toaster align="center" raised />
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
