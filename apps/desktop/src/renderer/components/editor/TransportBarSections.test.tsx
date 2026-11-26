// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createAgent } from "@ui-sdk/react/agent";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { TransportEndControls } from "./TransportBarSections";

const agent = createAgent();

function Harness({
  canExportMidi = true,
  onExportWav = vi.fn(),
  onExportMidi = vi.fn(),
  onExportStems = vi.fn(),
}: {
  canExportMidi?: boolean;
  onExportWav?: () => void;
  onExportMidi?: () => void;
  onExportStems?: () => void;
}) {
  const [exportOpen, setExportOpen] = useState(false);

  return (
    <TooltipProvider>
      <TransportEndControls
        draftMasterVolume={0.8}
        onDraftMasterVolumeChange={vi.fn()}
        onCommitMasterVolume={vi.fn()}
        onBeginMasterDrag={vi.fn()}
        onCancelMasterDrag={vi.fn()}
        exportOpen={exportOpen}
        onExportOpenChange={setExportOpen}
        canExportMidi={canExportMidi}
        onExportWav={() => {
          setExportOpen(false);
          onExportWav();
        }}
        onExportMidi={() => {
          setExportOpen(false);
          onExportMidi();
        }}
        onExportStems={() => {
          setExportOpen(false);
          onExportStems();
        }}
        composerOpen
        onComposerToggle={vi.fn()}
      />
    </TooltipProvider>
  );
}

describe("TransportEndControls export menu", () => {
  it("opens the Export menu and invokes export callbacks", async () => {
    const user = userEvent.setup();
    const onExportWav = vi.fn();
    const onExportMidi = vi.fn();
    const onExportStems = vi.fn();
    render(
      <Harness
        onExportWav={onExportWav}
        onExportMidi={onExportMidi}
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
