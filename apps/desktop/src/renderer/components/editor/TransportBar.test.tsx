// @vitest-environment jsdom
import "../../../test/setup-react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_PROJECT } from "@composer/song/demo";
import { mockComposerApi } from "../../../test/composer-api";
import { TransportBar } from "./TransportBar";

const toggle = vi.fn();
const toggleRecording = vi.fn();

vi.mock("@/hooks/usePlayback", () => ({
  usePlayback: () => ({
    isPlaying: false,
    toggle,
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
    useProjectSelection: () => ({ selection: project.selection, dispatch }),
    useProjectStoreMeta: () => ({
      needsSaving: false,
      autosaveError: null,
      isPreviewActive: false,
    }),
    useProjectStore: () => ({
      project,
      dispatch,
      store: { committed: project, preview: null, past: [], future: [] },
    }),
  };
});

vi.mock("@/hooks/useHearInput", () => ({ useHearInput: () => ({ isOn: false, toggle: vi.fn() }) }));

vi.mock("@/hooks/useArrangementSession", () => ({
  useArrangementSession: () => ({
    cycleEnabled: false,
    toggleCycle: vi.fn(),
  }),
}));

vi.mock("@/hooks/useProjectExport", () => ({
  useProjectExport: () => ({
    exportSong: vi.fn(),
    exportStems: vi.fn(),
    exportMidi: vi.fn(),
    cancelBounce: vi.fn(),
    isBouncing: false,
    canExportMidi: true,
    bounceProgressText: "",
    exportConfirmController: { open: vi.fn(), close: vi.fn() },
  }),
}));

vi.mock("@/lib/audio/audio-engine", () => ({
  audioEngine: {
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
    canRecord: true,
    ...overrides,
  };
}

describe("TransportBar", () => {
  beforeEach(() => {
    window.composer = mockComposerApi();
  });

  it("keeps its popups out of the area that moves the window on macOS", () => {
    const css = readFileSync(resolve(__dirname, "../../globals.css"), "utf8");
    const [, noDrag] = css.match(/([^{}/]+)\{\s*-webkit-app-region: no-drag;/) ?? [];
    if (!noDrag) throw new Error("globals.css has no no-drag rule.");
    const { container } = render(
      <TransportBar
        composerOpen={false}
        onComposerToggle={vi.fn()}
        browserOpen={false}
        keyboardOpen={false}
        onKeyboardToggle={vi.fn()}
        keyboardHasPads={false}
        onMixerToggle={vi.fn()}
        onBrowserToggle={vi.fn()}
        hasNews={false}
        recording={defaultRecording()}
      />,
    );

    // A popup that inherits the drag area makes the buttons ignore clicks while it is open.
    const popups = [...container.querySelectorAll('[popover], [role="tooltip"]')];
    expect(popups.length).toBeGreaterThan(0);
    expect(popups.filter((popup) => !popup.matches(noDrag))).toEqual([]);
  });

  it("starts playback from the play control when idle", async () => {
    const user = userEvent.setup();
    render(
      <TransportBar
        composerOpen={false}
        onComposerToggle={vi.fn()}
        browserOpen={false}
        keyboardOpen={false}
        onKeyboardToggle={vi.fn()}
        keyboardHasPads={false}
        onMixerToggle={vi.fn()}
        onBrowserToggle={vi.fn()}
        hasNews={false}
        recording={defaultRecording()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Play" }));
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it("shows stop recording on the record toggle while recording", () => {
    render(
      <TransportBar
        composerOpen={false}
        onComposerToggle={vi.fn()}
        browserOpen={false}
        keyboardOpen={false}
        onKeyboardToggle={vi.fn()}
        keyboardHasPads={false}
        onMixerToggle={vi.fn()}
        onBrowserToggle={vi.fn()}
        hasNews={false}
        recording={defaultRecording({ isRecording: true })}
      />,
    );

    expect(screen.getByRole("button", { name: "Record" })).toHaveAttribute(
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
        keyboardHasPads={false}
        onMixerToggle={vi.fn()}
        onBrowserToggle={vi.fn()}
        hasNews={false}
        recording={defaultRecording({ isRecording: true, recordingKind })}
      />
    );
    const { rerender } = render(transportWith("midi"));
    expect(screen.queryByTitle("Input level")).toBeNull();
    rerender(transportWith("audio"));
    expect(screen.getByTitle("Input level")).toBeInTheDocument();
  });
});
