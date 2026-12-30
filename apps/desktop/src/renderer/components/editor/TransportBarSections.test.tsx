// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { Toolbar } from "@ui-sdk/react/toolbar";
import { createAgent } from "@ui-sdk/react/agent";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  TransportEndControls,
  TransportPlaybackCluster,
  TransportProjectStatus,
} from "./TransportBarSections";

const agent = createAgent();

function TransportToolbar({ children }: { children: ReactNode }) {
  return <Toolbar aria-label="Transport controls">{children}</Toolbar>;
}

function Harness({
  canExportMidi = true,
  onExportSong = vi.fn(),
  onExportMidi = vi.fn(),
  onExportStems = vi.fn(),
}: {
  canExportMidi?: boolean;
  onExportSong?: (format: string) => void;
  onExportMidi?: () => void;
  onExportStems?: () => void;
}) {
  return (
    <TransportEndControls
      canExportMidi={canExportMidi}
      onExportSong={onExportSong}
      onExportMidi={onExportMidi}
      onExportStems={onExportStems}
      onSendFeedback={vi.fn()}
      composerOpen
      onComposerToggle={vi.fn()}
    />
  );
}

function MetronomeClusterHarness({
  bouncing = false,
  onMetronomeEnabledChange,
}: {
  bouncing?: boolean;
  onMetronomeEnabledChange?: (enabled: boolean) => void;
}) {
  const [metronomeEnabled, setMetronomeEnabled] = useState(false);

  return (
    <TransportPlaybackCluster
      isRecording={false}
        showsInputLevel={false}
      canRecord
      isPlaying={false}
      isBouncing={bouncing}
      cycleEnabled={false}
      metronomeEnabled={metronomeEnabled}
      onToggleMetronome={() => {
        onMetronomeEnabledChange?.(!metronomeEnabled);
        setMetronomeEnabled(!metronomeEnabled);
      }}
      onToggleRecording={vi.fn()}
      onTransportToggle={vi.fn()}
      onToggleCycle={vi.fn()}
      keyboardOpen={false}
      onKeyboardToggle={vi.fn()}
    />
  );
}

describe("TransportPlaybackCluster metronome", () => {
  it("places the metronome toggle beside cycle and presses it with click and Enter", async () => {
    const user = userEvent.setup();
    const onMetronomeEnabledChange = vi.fn();
    render(<MetronomeClusterHarness onMetronomeEnabledChange={onMetronomeEnabledChange} />, { wrapper: TransportToolbar });

    const cycle = screen.getByRole("button", { name: /cycle/i });
    const metronome = screen.getByRole("button", { name: "Metronome" });
    const buttons = screen.getAllByRole("button");
    expect(buttons.indexOf(metronome)).toBe(buttons.indexOf(cycle) + 1);
    expect(metronome).toHaveAttribute("aria-pressed", "false");
    expect(metronome).not.toHaveAttribute("aria-disabled");

    await user.click(metronome);
    expect(metronome).toHaveAttribute("aria-pressed", "true");
    await user.click(metronome);
    expect(metronome).toHaveAttribute("aria-pressed", "false");

    metronome.focus();
    await user.keyboard("{Enter}");
    expect(onMetronomeEnabledChange).toHaveBeenLastCalledWith(true);
    expect(metronome).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps the metronome focusable but unpressed while bouncing", async () => {
    const user = userEvent.setup();
    render(<MetronomeClusterHarness bouncing />, { wrapper: TransportToolbar });

    const metronome = screen.getByRole("button", { name: "Metronome" });
    expect(metronome).toHaveAttribute("aria-disabled", "true");
    metronome.focus();
    expect(metronome).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(metronome).toHaveAttribute("aria-pressed", "false");
  });

  it("exposes the metronome toggle to the UI SDK agent", async () => {
    render(<MetronomeClusterHarness />, { wrapper: TransportToolbar });

    const components = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== "more");
    for (const entry of components) {
      expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy();
    }
    expect(components.map((entry) => entry.label)).toContain("Metronome");

    const result = await agent.act({
      steps: [{ ref: "Metronome", action: "press" }],
    });
    expect(result.ok, result.error?.message).toBe(true);
    expect(screen.getByRole("button", { name: "Metronome" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});

describe("TransportProjectStatus", () => {
  it("shows save state without the song name", () => {
    const { rerender } = render(<TransportProjectStatus needsSaving autosaveError={null} />, {
      wrapper: TransportToolbar,
    });

    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();

    rerender(<TransportProjectStatus needsSaving={false} autosaveError={null} />);
    expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument();

    rerender(<TransportProjectStatus needsSaving autosaveError="The disk is full." />);
    expect(screen.getByRole("alert")).toHaveTextContent("Auto-save failed. The disk is full.");
  });
});

describe("TransportEndControls export menu", () => {
  it("opens the Export menu and invokes export callbacks", async () => {
    const user = userEvent.setup();
    const onExportSong = vi.fn();
    const onExportMidi = vi.fn();
    const onExportStems = vi.fn();
    render(
      <Harness
        onExportSong={onExportSong}
        onExportMidi={onExportMidi}
        onExportStems={onExportStems}
      />,
      { wrapper: TransportToolbar },
    );

    const trigger = screen.getByRole("button", { name: "Export" });
    await user.click(trigger);
    await user.click(screen.getByRole("menuitem", { name: /^Song as WAV/ }));
    await user.click(trigger);
    await user.click(screen.getByRole("menuitem", { name: /^Song as MP3/ }));
    expect(onExportSong.mock.calls).toEqual([["wav"], ["mp3"]]);

    await user.click(trigger);
    await user.click(screen.getByRole("menuitem", { name: /^MIDI tracks/ }));
    expect(onExportMidi).toHaveBeenCalledTimes(1);

    await user.click(trigger);
    await user.click(
      screen.getByRole("menuitem", { name: /^Track stems as WAV/ }),
    );
    expect(onExportStems).toHaveBeenCalledTimes(1);
  });

  it("keeps MIDI export discoverable while disabled when there are no MIDI notes", async () => {
    const user = userEvent.setup();
    const onExportMidi = vi.fn();
    render(<Harness canExportMidi={false} onExportMidi={onExportMidi} />, { wrapper: TransportToolbar });

    const trigger = screen.getByRole("button", { name: "Export" });
    trigger.focus();
    await user.keyboard("{ArrowDown>5}");

    const midiItem = screen.getByRole("menuitem", { name: /^MIDI tracks/ });
    expect(midiItem).toHaveFocus();
    expect(midiItem).toHaveAttribute("aria-disabled", "true");

    await user.keyboard("{Enter}");
    expect(onExportMidi).not.toHaveBeenCalled();
  });

  it("exposes Export menu actions to the UI SDK agent", async () => {
    const onExportStems = vi.fn();
    render(<Harness onExportStems={onExportStems} />, { wrapper: TransportToolbar });

    const components = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== "more");
    for (const entry of components) {
      expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy();
    }
    expect(components.map((entry) => entry.label)).toContain("Export");

    const result = await agent.act({
      steps: [
        { ref: "Export", action: "press", args: ["Track stems as WAV"] },
      ],
    });
    expect(result.ok, result.error?.message).toBe(true);
    expect(onExportStems).toHaveBeenCalledTimes(1);
  });
});
