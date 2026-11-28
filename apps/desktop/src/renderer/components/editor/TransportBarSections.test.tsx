// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createAgent } from "@ui-sdk/react/agent";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  TransportEndControls,
  TransportPlaybackCluster,
  TransportProjectStatus,
} from "./TransportBarSections";

const agent = createAgent();

function Harness({
  canExportMidi = true,
  canExportMusicXml = true,
  onExportWav = vi.fn(),
  onExportMidi = vi.fn(),
  onExportMusicXml = vi.fn(),
  onExportStems = vi.fn(),
}: {
  canExportMidi?: boolean;
  canExportMusicXml?: boolean;
  onExportWav?: () => void;
  onExportMidi?: () => void;
  onExportMusicXml?: () => void;
  onExportStems?: () => void;
}) {
  const [exportOpen, setExportOpen] = useState(false);

  return (
    <TransportEndControls
      draftMasterVolume={0.8}
      onDraftMasterVolumeChange={vi.fn()}
      onCommitMasterVolume={vi.fn()}
      onBeginMasterDrag={vi.fn()}
      onCancelMasterDrag={vi.fn()}
      exportOpen={exportOpen}
      onExportOpenChange={setExportOpen}
      canExportMidi={canExportMidi}
      canExportMusicXml={canExportMusicXml}
      onExportWav={() => {
        setExportOpen(false);
        onExportWav();
      }}
      onExportMidi={() => {
        setExportOpen(false);
        onExportMidi();
      }}
      onExportMusicXml={() => {
        setExportOpen(false);
        onExportMusicXml();
      }}
      onExportStems={() => {
        setExportOpen(false);
        onExportStems();
      }}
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
      canRecord
      isPlaying={false}
      isBouncing={bouncing}
      cycleEnabled={false}
      beatsPerBar={4}
      projectEndBeat={128}
      metronomeEnabled={metronomeEnabled}
      onMetronomeEnabledChange={(enabled) => {
        onMetronomeEnabledChange?.(enabled);
        setMetronomeEnabled(enabled);
      }}
      onToggleRecording={vi.fn()}
      onTransportToggle={vi.fn()}
      onToggleCycle={vi.fn()}
    />
  );
}

describe("TransportPlaybackCluster metronome", () => {
  it("places the metronome toggle beside cycle and presses it with click and Enter", async () => {
    const user = userEvent.setup();
    const onMetronomeEnabledChange = vi.fn();
    render(<MetronomeClusterHarness onMetronomeEnabledChange={onMetronomeEnabledChange} />);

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
    render(<MetronomeClusterHarness bouncing />);

    const metronome = screen.getByRole("button", { name: "Metronome" });
    expect(metronome).toHaveAttribute("aria-disabled", "true");
    metronome.focus();
    expect(metronome).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(metronome).toHaveAttribute("aria-pressed", "false");
  });

  it("exposes the metronome toggle to the UI SDK agent", async () => {
    render(<MetronomeClusterHarness />);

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
    const { rerender } = render(
      <TransportProjectStatus isPreviewActive={false} isContentDirty />,
    );

    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();

    rerender(<TransportProjectStatus isPreviewActive isContentDirty={false} />);
    expect(screen.getByText("Unapplied preview")).toBeInTheDocument();
    expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument();

    rerender(<TransportProjectStatus isPreviewActive={false} isContentDirty={false} />);
    expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument();
    expect(screen.queryByText("Unapplied preview")).not.toBeInTheDocument();
  });
});

describe("TransportEndControls export menu", () => {
  it("opens the Export menu and invokes export callbacks", async () => {
    const user = userEvent.setup();
    const onExportWav = vi.fn();
    const onExportMidi = vi.fn();
    const onExportMusicXml = vi.fn();
    const onExportStems = vi.fn();
    render(
      <Harness
        onExportWav={onExportWav}
        onExportMidi={onExportMidi}
        onExportMusicXml={onExportMusicXml}
        onExportStems={onExportStems}
      />,
    );

    const trigger = screen.getByRole("button", { name: "Export" });
    await user.click(trigger);
    await user.click(screen.getByRole("menuitem", { name: /^Song as WAV/ }));
    expect(onExportWav).toHaveBeenCalledTimes(1);

    await user.click(trigger);
    await user.click(screen.getByRole("menuitem", { name: /^MIDI tracks/ }));
    expect(onExportMidi).toHaveBeenCalledTimes(1);

    await user.click(trigger);
    await user.click(screen.getByRole("menuitem", { name: /^MusicXML/ }));
    expect(onExportMusicXml).toHaveBeenCalledTimes(1);

    await user.click(trigger);
    await user.click(
      screen.getByRole("menuitem", { name: /^Track stems as WAV/ }),
    );
    expect(onExportStems).toHaveBeenCalledTimes(1);
  });

  it("keeps MIDI export discoverable while disabled when there are no MIDI notes", async () => {
    const user = userEvent.setup();
    const onExportMidi = vi.fn();
    render(<Harness canExportMidi={false} onExportMidi={onExportMidi} />);

    const trigger = screen.getByRole("button", { name: "Export" });
    trigger.focus();
    await user.keyboard("{ArrowDown}{ArrowDown}");

    const midiItem = screen.getByRole("menuitem", { name: /^MIDI tracks/ });
    expect(midiItem).toHaveFocus();
    expect(midiItem).toHaveAttribute("aria-disabled", "true");

    await user.keyboard("{Enter}");
    expect(onExportMidi).not.toHaveBeenCalled();
  });

  it("exposes Export menu actions to the UI SDK agent", async () => {
    const onExportStems = vi.fn();
    render(<Harness onExportStems={onExportStems} />);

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
