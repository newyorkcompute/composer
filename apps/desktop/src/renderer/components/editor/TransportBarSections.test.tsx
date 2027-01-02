// @vitest-environment jsdom
import "../../../test/setup-react";
import type { BarRange } from "@composer/song";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { Toolbar } from "@ui-sdk/react/toolbar";
import { createAgent } from "@ui-sdk/react/agent";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  TransportExportMenu,
  TransportProjectStatus,
  TransportToolsCluster,
} from "./TransportBarSections";

const hearInput = vi.hoisted(() => ({ isOn: false, toggle: vi.fn() }));
vi.mock("@/hooks/useHearInput", () => ({ useHearInput: () => hearInput }));

const agent = createAgent();

function TransportToolbar({ children }: { children: ReactNode }) {
  return <Toolbar aria-label="Transport controls">{children}</Toolbar>;
}

function Harness({
  canExportMidi = true,
  onExportSong = vi.fn(),
  onExportMidi = vi.fn(),
  onExportStems = vi.fn(),
  onPublishSong,
  selectedBars = null,
}: {
  canExportMidi?: boolean;
  selectedBars?: BarRange | null;
  onExportSong?: (format: string) => void;
  onExportMidi?: () => void;
  onExportStems?: () => void;
  onPublishSong?: () => void;
}) {
  return (
    <TransportExportMenu
      disabled={false}
      canExportMidi={canExportMidi}
      selectedBars={selectedBars}
      onExportSong={onExportSong}
      onExportMidi={onExportMidi}
      onExportStems={onExportStems}
      onPublishSong={onPublishSong}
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
    <TransportToolsCluster
      isRecording={false}
      isBouncing={bouncing}
      metronomeEnabled={metronomeEnabled}
      onToggleMetronome={() => {
        onMetronomeEnabledChange?.(!metronomeEnabled);
        setMetronomeEnabled(!metronomeEnabled);
      }}
      keyboardOpen={false}
      onKeyboardToggle={vi.fn()}
      keyboardHasPads={false}
    />
  );
}

describe("TransportToolsCluster metronome", () => {
  it("places the metronome toggle before the keyboard and presses it with click and Enter", async () => {
    const user = userEvent.setup();
    const onMetronomeEnabledChange = vi.fn();
    render(<MetronomeClusterHarness onMetronomeEnabledChange={onMetronomeEnabledChange} />, { wrapper: TransportToolbar });

    const metronome = screen.getByRole("button", { name: "Metronome" });
    const hearYourself = screen.getByRole("button", { name: "Hear yourself" });
    const keyboard = screen.getByRole("button", { name: "On-screen keyboard" });
    expect(screen.getAllByRole("button")).toEqual([metronome, hearYourself, keyboard]);
    expect(metronome).toHaveAttribute("aria-pressed", "false");
    expect(metronome).not.toHaveAttribute("aria-disabled");

    await user.click(hearYourself);
    expect(hearInput.toggle).toHaveBeenCalledOnce();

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

describe("TransportExportMenu", () => {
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
    expect(onExportSong.mock.calls).toEqual([["wav", undefined], ["mp3", undefined]]);

    await user.click(trigger);
    await user.click(screen.getByRole("menuitem", { name: /^MIDI tracks/ }));
    expect(onExportMidi).toHaveBeenCalledTimes(1);

    await user.click(trigger);
    await user.click(
      screen.getByRole("menuitem", { name: /^Track stems as WAV/ }),
    );
    expect(onExportStems).toHaveBeenCalledTimes(1);
  });

  it("exports only the selected bars when asked to, and the whole song again next time", async () => {
    const user = userEvent.setup();
    const bars = { startBar: 4, endBar: 8 };
    const onExportSong = vi.fn();
    const onExportStems = vi.fn();
    render(<Harness selectedBars={bars} onExportSong={onExportSong} onExportStems={onExportStems} />, {
      wrapper: TransportToolbar,
    });

    const trigger = screen.getByRole("button", { name: "Export" });
    await user.click(trigger);
    await user.click(screen.getByRole("menuitemcheckbox", { name: /^Only bars 5–8/ }));
    await user.click(screen.getByRole("menuitem", { name: /^Bars 5–8 as MP3/ }));
    expect(onExportSong).toHaveBeenLastCalledWith("mp3", bars);

    await user.click(trigger);
    expect(screen.getByRole("menuitemcheckbox")).toHaveAttribute("aria-checked", "false");
    await user.click(screen.getByRole("menuitem", { name: /^Track stems as WAV/ }));
    expect(onExportStems).toHaveBeenLastCalledWith(undefined);
  });

  it("says how to select bars while there are none", async () => {
    render(<Harness />, { wrapper: TransportToolbar });
    await userEvent.click(screen.getByRole("button", { name: "Export" }));
    const item = screen.getByRole("menuitemcheckbox", { name: /^Only selected bars/ });
    expect(item).toHaveAttribute("aria-disabled", "true");
    expect(item).toHaveTextContent("Drag above the bar numbers first");
  });

  it("offers to publish only where songs can go on the website", async () => {
    const onPublishSong = vi.fn();
    const { rerender } = render(<Harness />, { wrapper: TransportToolbar });
    await userEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(screen.queryByRole("menuitem", { name: /Publish song/ })).toBeNull();

    rerender(<Harness onPublishSong={onPublishSong} />);
    await userEvent.click(await screen.findByRole("menuitem", { name: /Publish song/ }));
    expect(onPublishSong).toHaveBeenCalledOnce();
  });

  it("keeps MIDI export discoverable while disabled when there are no MIDI notes", async () => {
    const user = userEvent.setup();
    const onExportMidi = vi.fn();
    render(<Harness canExportMidi={false} onExportMidi={onExportMidi} />, { wrapper: TransportToolbar });

    const trigger = screen.getByRole("button", { name: "Export" });
    trigger.focus();
    await user.keyboard("{ArrowDown>6}");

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
