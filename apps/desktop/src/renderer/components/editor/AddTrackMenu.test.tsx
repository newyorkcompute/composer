// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createAgent } from "@ui-sdk/react/agent";
import { describe, expect, it, vi } from "vitest";
import { AddTrackMenu } from "./AddTrackMenu";

const agent = createAgent();

function renderMenu(
  overrides: Partial<React.ComponentProps<typeof AddTrackMenu>> = {},
) {
  const props = {
    importError: null,
    onAddMidiTrack: vi.fn(),
    onAddAudioTrack: vi.fn(),
    onImportMidi: vi.fn(),
    onImportMusicXml: vi.fn(),
    onImportAudio: vi.fn(),
    ...overrides,
  };

  return {
    ...props,
    ...render(<AddTrackMenu {...props} />),
  };
}

describe("AddTrackMenu", () => {
  it("opens the track menu and fires action callbacks", async () => {
    const user = userEvent.setup();
    const {
      onAddMidiTrack,
      onAddAudioTrack,
      onImportMidi,
      onImportMusicXml,
      onImportAudio,
    } = renderMenu();

    await user.click(
      screen.getByRole("button", { name: "Add track or import" }),
    );

    await user.click(screen.getByRole("menuitem", { name: "New MIDI track" }));
    expect(onAddMidiTrack).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole("button", { name: "Add track or import" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Import MIDI…" }));
    expect(onImportMidi).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole("button", { name: "Add track or import" }),
    );
    await user.click(
      screen.getByRole("menuitem", { name: "Import MusicXML…" }),
    );
    expect(onImportMusicXml).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole("button", { name: "Add track or import" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "New audio track" }));
    expect(onAddAudioTrack).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole("button", { name: "Add track or import" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Import audio…" }));
    expect(onImportAudio).toHaveBeenCalledTimes(1);
  });

  it("supports keyboard navigation and returns focus to trigger on Escape", async () => {
    const user = userEvent.setup();
    const { onImportMidi } = renderMenu();
    const trigger = screen.getByRole("button", { name: "Add track or import" });

    trigger.focus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "New MIDI track" })).toHaveFocus();

    await user.keyboard("{ArrowDown}{Enter}");
    expect(onImportMidi).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveFocus();

    await user.keyboard("{ArrowDown}{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("exposes named menu actions to the UI SDK agent", async () => {
    const { onAddAudioTrack } = renderMenu();

    const components = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== "more");
    for (const entry of components) {
      expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy();
    }
    expect(components.map((entry) => entry.label)).toContain("Add track or import");

    const result = await agent.act({
      steps: [
        { ref: "Add track or import", action: "press", args: ["New audio track"] },
      ],
    });
    expect(result.ok, result.error?.message).toBe(true);
    expect(onAddAudioTrack).toHaveBeenCalledTimes(1);
  });

  it("shows import errors", () => {
    renderMenu({ importError: "Could not import MIDI file" });

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Could not import MIDI file",
    );
  });
});
