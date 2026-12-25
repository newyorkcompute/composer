// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createAgent } from "@ui-sdk/react/agent";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppSettingsDialog } from "./AppSettingsDialog";
import { mockComposerApi } from "../../../test/composer-api";

const agent = createAgent();

vi.mock("./RecordingSettingsSection", () => ({
  RecordingSettingsSection: () => <p>Recording settings</p>,
}));

describe("AppSettingsDialog", () => {
  beforeEach(() => {
    window.composer = mockComposerApi();
  });

  it("loads OpenAI settings once when opened and does not refresh agent availability", async () => {
    const onChatSettingsChange = vi.fn();
    const { rerender } = render(
      <AppSettingsDialog
        open
        onOpenChange={vi.fn()}
        onChatSettingsChange={onChatSettingsChange}
      />,
    );

    await screen.findByText("Key saved");
    expect(window.composer.settings.getOpenAi).toHaveBeenCalledTimes(1);
    expect(onChatSettingsChange).not.toHaveBeenCalled();

    rerender(
      <AppSettingsDialog
        open
        onOpenChange={vi.fn()}
        onChatSettingsChange={onChatSettingsChange}
      />,
    );

    await waitFor(() => {
      expect(window.composer.settings.getOpenAi).toHaveBeenCalledTimes(1);
    });
    expect(onChatSettingsChange).not.toHaveBeenCalled();
  });

  it("wires dialog title, close button, and Escape dismissal", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(<AppSettingsDialog open onOpenChange={onOpenChange} />);

    await screen.findByText("Key saved");
    const dialog = screen.getByRole("dialog", { name: "Settings" });
    expect(dialog).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Close settings" }));
    expect(onOpenChange).toHaveBeenCalledWith(false, expect.anything());

    await user.keyboard("{Escape}");
    expect(onOpenChange).toHaveBeenCalledTimes(2);
  });

  it("does not load settings while closed and keeps sections mounted during exit transition", async () => {
    let finishExit: (() => void) | undefined;
    const finished = new Promise<void>((resolve) => {
      finishExit = resolve;
    });

    const { rerender } = render(
      <AppSettingsDialog open={false} onOpenChange={vi.fn()} />,
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(window.composer.settings.getOpenAi).not.toHaveBeenCalled();

    rerender(<AppSettingsDialog open onOpenChange={vi.fn()} />);
    await screen.findByText("Key saved");
    expect(window.composer.settings.getOpenAi).toHaveBeenCalledTimes(1);

    const dialog = screen.getByRole("dialog", { name: "Settings" });
    const getAnimationsSpy = vi
      .spyOn(dialog, "getAnimations")
      .mockReturnValue([{ finished } as unknown as Animation]);

    rerender(<AppSettingsDialog open={false} onOpenChange={vi.fn()} />);

    expect(screen.getByText("Key saved")).toBeInTheDocument();

    getAnimationsSpy.mockReturnValue([]);
    finishExit?.();
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    getAnimationsSpy.mockRestore();
  });

  it("exposes the Settings dialog to the UI SDK agent", async () => {
    const onOpenChange = vi.fn();
    function Harness() {
      const [open, setOpen] = useState(true);
      return (
        <AppSettingsDialog
          open={open}
          onOpenChange={(next) => {
            onOpenChange(next);
            setOpen(next);
          }}
        />
      );
    }

    render(<Harness />);

    await screen.findByText("Key saved");
    const components = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== "more" && entry.component !== "closed");
    for (const entry of components) {
      expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy();
    }
    expect(components.map((entry) => entry.label)).toContain("Settings");

    const result = await agent.act({
      steps: [{ ref: "Settings", action: "setOpen", args: [false] }],
    });
    expect(result.ok, result.error?.message).toBe(true);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows one page at a time and keeps a key that is typed but not saved", async () => {
    const user = userEvent.setup();
    render(<AppSettingsDialog open onOpenChange={vi.fn()} />);
    expect(screen.getByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("combobox", { name: "Appearance" })).toBeVisible();

    await user.click(screen.getByRole("tab", { name: "API keys" }));
    expect(screen.queryByRole("combobox", { name: "Appearance" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Anthropic Claude" }));
    const field = within(screen.getByRole("region", { name: "Anthropic Claude" })).getByLabelText(
      "API key",
    );
    await user.type(field, "sk-ant");

    await user.click(screen.getByRole("tab", { name: "Recording" }));
    expect(screen.getByText("Recording settings")).toBeVisible();
    await user.click(screen.getByRole("tab", { name: "API keys" }));
    expect(screen.queryByText("Recording settings")).not.toBeInTheDocument();
    expect(field).toBeVisible();
    expect(field).toHaveValue("sk-ant");
  });

  it("leads from sound profiles to the ElevenLabs key they need", async () => {
    const user = userEvent.setup();
    render(<AppSettingsDialog open initialPage="music" onOpenChange={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "Add ElevenLabs key" }));
    expect(screen.getByRole("tab", { name: "API keys" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: "ElevenLabs" })).toBeVisible();
  });
});
