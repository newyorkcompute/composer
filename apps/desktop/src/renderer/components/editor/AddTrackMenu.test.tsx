// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AddTrackMenu } from "./AddTrackMenu";

function renderMenu(
  overrides: Partial<React.ComponentProps<typeof AddTrackMenu>> = {},
) {
  const props = {
    importError: null,
    onAddMidiTrack: vi.fn(),
    onAddAudioTrack: vi.fn(),
    onImportMidi: vi.fn(),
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
      onImportAudio,
    } = renderMenu();

    await user.click(
      screen.getByRole("button", { name: "Add track or import" }),
    );

    await user.click(screen.getByRole("button", { name: "New MIDI track" }));
    expect(onAddMidiTrack).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole("button", { name: "Add track or import" }),
    );
    await user.click(screen.getByRole("button", { name: "Import MIDI…" }));
    expect(onImportMidi).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole("button", { name: "Add track or import" }),
    );
    await user.click(screen.getByRole("button", { name: "New audio track" }));
    expect(onAddAudioTrack).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole("button", { name: "Add track or import" }),
    );
    await user.click(screen.getByRole("button", { name: "Import audio…" }));
    expect(onImportAudio).toHaveBeenCalledTimes(1);
  });

  it("shows import errors", () => {
    renderMenu({ importError: "Could not import MIDI file" });

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Could not import MIDI file",
    );
  });
});
