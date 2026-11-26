// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createAgent } from "@ui-sdk/react/agent";
import { describe, expect, it, vi } from "vitest";
import { ArrangementSessionProvider } from "@/hooks/useArrangementSession";
import type { ArrangementClipCommands } from "@/hooks/useArrangementClipCommands";
import { ArrangementEditControls } from "./ArrangementEditControls";

const agent = createAgent();

function createCommands(
  overrides: Partial<ArrangementClipCommands> = {},
): ArrangementClipCommands {
  return {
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
    ...overrides,
  };
}

function renderControls(overrides: Partial<ArrangementClipCommands> = {}) {
  const commands = createCommands(overrides);
  const view = render(
    <ArrangementSessionProvider>
      <ArrangementEditControls commands={commands} />
    </ArrangementSessionProvider>,
  );
  return { commands, ...view };
}

describe("ArrangementEditControls", () => {
  it("selects snap modes through the radio menu and closes on select", async () => {
    const user = userEvent.setup();
    renderControls();

    const trigger = screen.getByRole("button", { name: "Snap grid: 1/4" });
    await user.click(trigger);

    expect(
      screen.getByRole("menuitemradio", { name: /^1\/4/ }),
    ).toHaveAttribute("aria-checked", "true");

    await user.click(screen.getByRole("menuitemradio", { name: /^Bar/ }));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Snap grid: Bar" }),
    ).toBeInTheDocument();
  });

  it("supports keyboard navigation across snap options", async () => {
    const user = userEvent.setup();
    renderControls();

    const trigger = screen.getByRole("button", { name: "Snap grid: 1/4" });
    trigger.focus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitemradio", { name: /^Bar/ })).toHaveFocus();

    await user.keyboard("{ArrowDown}{Enter}");
    expect(
      screen.getByRole("button", { name: "Snap grid: Beat" }),
    ).toHaveFocus();
  });

  it("wires clip edit action buttons and disabled states", async () => {
    const user = userEvent.setup();
    const { commands } = renderControls({ canPaste: false });

    await user.click(screen.getByRole("button", { name: "Copy clips" }));
    expect(commands.copy).toHaveBeenCalledTimes(1);
    const pasteButton = screen.getByRole("button", { name: "Paste clips" });
    expect(pasteButton).toHaveAttribute("aria-disabled", "true");
    await user.click(pasteButton);
    expect(commands.paste).not.toHaveBeenCalled();
  });

  it("exposes the Snap grid menu to the UI SDK agent", async () => {
    renderControls();

    const components = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== "more");
    for (const entry of components) {
      expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy();
    }
    expect(components.map((entry) => entry.label)).toContain("Snap grid: 1/4");

    const result = await agent.act({
      steps: [{ ref: "Snap grid: 1/4", action: "press", args: ["Off"] }],
    });
    expect(result.ok, result.error?.message).toBe(true);
    expect(
      screen.getByRole("button", { name: "Snap grid: Off" }),
    ).toBeInTheDocument();
  });
});
