// @vitest-environment jsdom
import "../../../test/setup-react";
import { createRef } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectStoreProvider } from "@/hooks/useProjectStore";
import { DEMO_PROJECT } from "@composer/song";
import type { OpenProjectResult } from "../../../shared/ipc";
import { EditorApp } from "./EditorApp";

function renderEditorApp() {
  return render(
    <ProjectStoreProvider>
      <EditorApp />
    </ProjectStoreProvider>,
  );
}

vi.mock("./PianoRoll", () => ({
  PianoRoll: () => <div aria-label="Piano roll panel" />,
}));
vi.mock("./AudioEditor", () => ({
  AudioEditor: () => <div aria-label="Audio editor panel" />,
}));
vi.mock("./RightRail", () => ({
  RightRail: ({ open }: { open: boolean }) => (
    <aside aria-label="Composer panel" data-state={open ? "open" : "closed"} />
  ),
}));
vi.mock("./LoopBrowserPanel", () => ({
  LoopBrowserPanel: () => <div aria-label="Loop browser panel" />,
}));
vi.mock("./ArrangementGrid", () => ({
  ArrangementGrid: () => <div role="status">Arrangement grid</div>,
}));
vi.mock("./GlobalPreviewBanner", () => ({
  GlobalPreviewBanner: () => null,
}));
vi.mock("./AppSettingsDialog", () => ({
  AppSettingsDialog: () => null,
}));
vi.mock("./AddTrackMenu", () => ({
  AddTrackMenu: () => null,
}));
vi.mock("./SnapMenu", () => ({
  SnapMenu: () => null,
}));
vi.mock("./ZoomControls", () => ({
  ZoomControls: () => null,
}));
vi.mock("./PanelResizeSeparator", () => ({
  PanelResizeSeparator: () => null,
}));

vi.mock("@/hooks/useEditorShell", () => ({
  useEditorShell: () => ({
    shellRef: createRef<HTMLDivElement>(),
    pianoRollExpandedHeight: 280,
    pianoRollSizeBounds: { min: 120, max: 480, default: 240 },
    composerWidth: 360,
    composerDesktopBounds: { min: 280, max: 640, default: 360 },
    composerMobileHeight: 280,
    composerMobileBounds: { min: 200, max: 600, default: 360 },
    browserWidth: 280,
    browserDesktopBounds: { min: 200, max: 480, default: 280 },
    trackHeaderWidth: 240,
    trackHeaderSizeBounds: { min: 180, max: 400, default: 240 },
    pianoRollHeight: 0,
    setPianoRollPanelHeight: vi.fn(),
    setComposerPanelWidth: vi.fn(),
    setComposerPanelMobileHeight: vi.fn(),
    setBrowserPanelWidth: vi.fn(),
    setTrackHeaderPanelWidth: vi.fn(),
    previewPianoRollHeight: vi.fn(),
    previewComposerPanelWidth: vi.fn(),
    previewComposerPanelMobileHeight: vi.fn(),
    previewBrowserPanelWidth: vi.fn(),
    previewTrackHeaderWidth: vi.fn(),
    timelineScrollRef: createRef<HTMLDivElement>(),
    clipScrollRef: createRef<HTMLDivElement>(),
    trackScrollRef: createRef<HTMLDivElement>(),
    revealSelectedTrack: vi.fn(),
    fitSong: vi.fn(),
    handleClipScroll: vi.fn(),
    handleTimelineScroll: vi.fn(),
    pixelsPerBeat: 40,
    trackRowHeight: 56,
  }),
}));

vi.mock("@/hooks/useEditorFileImport", () => ({
  useEditorFileImport: () => ({
    importNotice: null,
    dismissImportReport: vi.fn(),
    showExternalDropOverlay: false,
    dropGuide: null,
    handleMidiImport: vi.fn(),
    handleAudioImport: vi.fn(),
    handleFileDragEnter: vi.fn(),
    handleFileDragOver: vi.fn(),
    handleFileDragLeave: vi.fn(),
    handleFileDrop: vi.fn(),
  }),
}));

vi.mock("@/hooks/useEditorMcpBridge", () => ({
  useEditorMcpBridge: () => undefined,
}));

vi.mock("@/hooks/useRecording", () => ({
  useRecording: () => ({
    isRecording: false,
    toggleRecording: vi.fn(),
    stopRecordingIfActive: vi.fn(),
    recordingNotice: null,
    canRecord: true,
  }),
}));

vi.mock("@/hooks/useClearTrackSelectionOnOutsideClick", () => ({
  useClearTrackSelectionOnOutsideClick: () => undefined,
}));

vi.mock("@/hooks/useTrackKeyboardShortcuts", () => ({
  useTrackKeyboardShortcuts: () => undefined,
}));

vi.mock("@/hooks/useActiveEditingSurface", () => ({
  useActiveEditingSurface: () => "arrangement",
}));

vi.mock("@/hooks/useArrangementClipCommands", () => ({
  useArrangementClipCommands: () => ({
    copy: vi.fn(),
    paste: vi.fn(() => true),
    pasteAt: vi.fn(() => true),
    canPasteAt: vi.fn(() => true),
    createEmptyMidiRegion: vi.fn(() => true),
    duplicate: vi.fn(),
    deleteClips: vi.fn(),
    split: vi.fn(),
    canCopy: true,
    canPaste: true,
    canDuplicate: true,
    canDelete: true,
    canSplit: true,
  }),
}));

vi.mock("@/hooks/useProjectExport", () => ({
  useProjectExport: () => ({
    exportWav: vi.fn(),
    exportStems: vi.fn(),
    exportMidi: vi.fn(),
    cancelBounce: vi.fn(),
    exportNotice: null,
    isBouncing: false,
    canExportMidi: true,
    bounceProgressText: "",
    exportConfirmController: { open: vi.fn(), close: vi.fn() },
  }),
}));

vi.mock("@/hooks/usePlayback", () => ({
  usePlayback: () => ({
    isPlaying: false,
    play: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn(),
  }),
}));

vi.mock("@/lib/audio/audio-engine", () => ({
  onTrackPluginChange: () => () => undefined,
  audioEngine: {
    getCurrentBeat: () => 0,
    subscribe: () => () => undefined,
    isMetronomeEnabled: () => false,
    setMetronomeEnabled: vi.fn(),
  },
}));

function setupComposerMock() {
  window.composer = {
    nativeEngine: {
      getSetting: vi.fn().mockResolvedValue({ isAvailable: false, isEnabled: false }),
      setEnabled: vi.fn(),
      start: vi.fn(),
      send: vi.fn(),
      onStatus: vi.fn(() => () => undefined),
      onPlugin: vi.fn(),
      listPlugins: vi.fn(async () => []),
      startOffline: vi.fn(),
      sendOffline: vi.fn(),
      stopOffline: vi.fn(),
      onExit: vi.fn(() => () => undefined),
    },
    projects: {
      open: vi.fn(),
      save: vi.fn(),
      saveAs: vi.fn(),
      startNew: vi.fn(),
      getGeneration: vi.fn().mockResolvedValue({
        projectGeneration: 1,
        viewState: { browserOpen: true },
      }),
      autosave: vi.fn().mockResolvedValue(undefined),
      loadRecovery: vi.fn().mockResolvedValue(null),
      setDirty: vi.fn().mockResolvedValue(undefined),
      setViewState: vi.fn().mockResolvedValue(undefined),
      syncPreviewManifest: vi.fn().mockResolvedValue(undefined),
      clearPreviewManifest: vi.fn().mockResolvedValue(undefined),
      rejectPreviewManifest: vi.fn().mockResolvedValue(undefined),
      confirmDiscard: vi.fn().mockResolvedValue(true),
    },
    app: {
      onMenuCommand: vi.fn(() => () => undefined),
      setHistoryState: vi.fn().mockResolvedValue(undefined),
      onProjectOpened: vi.fn(() => () => undefined),
      onPreviewDiscardedByMain: vi.fn(() => () => undefined),
      onSaveBeforeClose: vi.fn(() => () => undefined),
      respondToClose: vi.fn(),
    },
    files: {
      importMidi: vi.fn(),
      importAudio: vi.fn(),
      importAudioData: vi.fn(),
      deleteStagedAsset: vi.fn(),
      exportMidi: vi.fn(),
      exportWav: vi.fn(),
      exportWavStems: vi.fn(),
    },
  } as unknown as typeof window.composer;
}

describe("EditorApp", () => {
  beforeEach(() => {
    document.title = "Composer";
    setupComposerMock();
  });

  // Startup runs once per module load, so the test that waits for it goes first.
  it("keeps the sidebar hidden until it knows a recovered project had it closed", async () => {
    let recover: ((opened: OpenProjectResult) => void) | undefined;
    window.composer.projects.loadRecovery = () =>
      new Promise((resolve) => {
        recover = resolve;
      });
    renderEditorApp();
    const sidebar = screen.getByLabelText("Browser");
    await waitFor(() => expect(recover).toBeDefined());
    expect(sidebar).toHaveAttribute("data-state", "closed");

    recover?.({
      project: DEMO_PROJECT,
      projectGeneration: 2,
      viewState: { browserOpen: false },
    });

    expect(await screen.findByText("Arrangement grid")).toBeInTheDocument();
    expect(sidebar).toHaveAttribute("data-state", "closed");

    await userEvent.setup().click(screen.getByRole("button", { name: "Show Browser" }));
    expect(sidebar).toHaveAttribute("data-state", "open");
  });

  it("sets document title to the project name while mounted", async () => {
    renderEditorApp();

    await waitFor(() => {
      expect(document.title).toBe("Untitled");
    });
    expect(screen.getByRole("heading", { level: 1, name: "Untitled" })).toBeInTheDocument();
  });

  it("resets document title to Composer after unmount", async () => {
    const { unmount } = renderEditorApp();
    await waitFor(() => {
      expect(document.title).toBe("Untitled");
    });

    unmount();
    expect(document.title).toBe("Composer");
  });

  it("toggles the Composer panel from the transport bar", async () => {
    const user = userEvent.setup();
    renderEditorApp();

    const askComposer = await screen.findByRole("button", { name: "Ask Composer" });
    expect(screen.getByLabelText("Composer panel")).toHaveAttribute("data-state", "closed");

    await user.click(askComposer);
    expect(askComposer).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("Composer panel")).toHaveAttribute("data-state", "open");
  });
});