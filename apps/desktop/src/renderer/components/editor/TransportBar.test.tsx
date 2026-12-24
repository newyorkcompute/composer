// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DEMO_PROJECT } from "@composer/song/demo";
import { TransportBar } from "./TransportBar";

const play = vi.fn();
const stop = vi.fn();
const toggleRecording = vi.fn();

vi.mock("@/hooks/usePlayback", () => ({
  usePlayback: () => ({
    isPlaying: false,
    play,
    stop,
  }),
}));

vi.mock("@/hooks/useProjectStore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/useProjectStore")>();
  const project = DEMO_PROJECT;
  const dispatch = vi.fn();
  return {
    ...actual,
    useProjectContent: () => ({
      project,
      dispatch,
      canUndo: false,
      canRedo: false,
    }),
    useProjectStoreMeta: () => ({
      isContentDirty: false,
      isPreviewActive: false,
    }),
    useProjectStore: () => ({
      project,
      dispatch,
      store: { committed: project, preview: null, past: [], future: [] },
    }),
  };
});

vi.mock("@/hooks/useArrangementSession", () => ({
  useArrangementSession: () => ({
    cycleEnabled: false,
    toggleCycle: vi.fn(),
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

vi.mock("@/lib/audio/playback-engine", () => ({
  playbackEngine: {
    getCurrentBeat: () => 0,
    subscribe: () => () => undefined,
    isMetronomeEnabled: () => false,
    setMetronomeEnabled: vi.fn(),
  },
}));

function defaultRecording(overrides: Partial<{
  isRecording: boolean;
  recordingKind: "audio" | "midi" | null;
  canRecord: boolean;
}> = {}) {
  return {
    isRecording: false,
    recordingKind: null,
    toggleRecording,
    stopRecordingIfActive: vi.fn(),
    recordingNotice: null,
    canRecord: true,
    ...overrides,
  };
}

describe("TransportBar", () => {
  it("starts playback from the play control when idle", async () => {
    const user = userEvent.setup();
    render(
      <TransportBar
        composerOpen={false}
        onComposerToggle={vi.fn()}
        browserOpen={false}
        keyboardOpen={false}
        onKeyboardToggle={vi.fn()}
        onBrowserToggle={vi.fn()}
        recording={defaultRecording()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Play" }));
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("shows stop recording on the record toggle while recording", () => {
    render(
      <TransportBar
        composerOpen={false}
        onComposerToggle={vi.fn()}
        browserOpen={false}
        keyboardOpen={false}
        onKeyboardToggle={vi.fn()}
        onBrowserToggle={vi.fn()}
        recording={defaultRecording({ isRecording: true })}
      />,
    );

    expect(screen.getByRole("button", { name: "Stop recording" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("shows the input level only while recording audio", () => {
    const transportWith = (recordingKind: "audio" | "midi") => (
      <TransportBar
        composerOpen={false}
        onComposerToggle={vi.fn()}
        browserOpen={false}
        keyboardOpen={false}
        onKeyboardToggle={vi.fn()}
        onBrowserToggle={vi.fn()}
        recording={defaultRecording({ isRecording: true, recordingKind })}
      />
    );
    const { rerender } = render(transportWith("midi"));
    expect(screen.queryByTitle("Input level")).toBeNull();
    rerender(transportWith("audio"));
    expect(screen.getByTitle("Input level")).toBeInTheDocument();
  });
});
