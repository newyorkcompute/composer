// @vitest-environment jsdom
import "../../../../test/setup-react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createAgent } from "@ui-sdk/react/agent";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { TrackRow } from "./TrackRow";
import { createMidiTrackFixture } from "./track-insert-test-fixtures";

const agent = createAgent();

vi.mock("@/hooks/useArrangementSession", () => ({
  useArrangementSession: () => ({ snapMode: "quarter-beat" as const }),
}));

const automationHidden = { visible: false as const };
const projectFixture = {
  lengthBars: 4,
  timeSignature: { beatsPerBar: 4, beatUnit: 4 },
};

function renderTrackRow(
  overrides: Partial<React.ComponentProps<typeof TrackRow>> = {},
) {
  const dispatch = vi.fn();
  const onSelectTrack = vi.fn();
  const onOpenTrack = vi.fn();
  const track = overrides.track ?? createMidiTrackFixture();

  const view = render(
    <TooltipProvider>
      <TrackRow
        track={track}
        index={0}
        isSelected={false}
        isAudible
        trackRowHeight={48}
        dispatch={dispatch}
        onSelectTrack={onSelectTrack}
        onOpenTrack={onOpenTrack}
        automationUi={automationHidden}
        project={projectFixture}
        {...overrides}
      />
    </TooltipProvider>,
  );

  return { dispatch, onSelectTrack, onOpenTrack, track, ...view };
}

describe("TrackRowContextMenu", () => {
  it("opens on right-click, selects the track, and dispatches Mute, Solo, and Delete", async () => {
    const user = userEvent.setup();
    const { dispatch, onSelectTrack, track } = renderTrackRow();

    const row = screen.getByRole("row", { name: `${track.name} track` });
    await user.pointer({ target: row, keys: "[MouseRight]" });

    expect(onSelectTrack).toHaveBeenCalledWith(track.id);
    expect(
      await screen.findByRole("menu", { name: `${track.name} track actions` }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("menuitem", { name: /^Mute/ }));
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_TRACK_MUTE",
      trackId: track.id,
      mute: true,
    });

    await user.pointer({ target: row, keys: "[MouseRight]" });
    await screen.findByRole("menu", { name: `${track.name} track actions` });
    await user.click(screen.getByRole("menuitem", { name: /^Solo/ }));
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_TRACK_SOLO",
      trackId: track.id,
      solo: true,
    });

    await user.pointer({ target: row, keys: "[MouseRight]" });
    await screen.findByRole("menu", { name: `${track.name} track actions` });
    await user.click(screen.getByRole("menuitem", { name: /^Delete Track/ }));
    expect(dispatch).toHaveBeenCalledWith({
      type: "REMOVE_TRACKS",
      trackIds: [track.id],
    });
  });

  it("opens via Shift+F10, navigates with arrows, returns focus on Escape, and focuses rename input", async () => {
    const user = userEvent.setup();
    const { track } = renderTrackRow();

    const row = screen.getByRole("row", { name: `${track.name} track` });
    row.focus();
    expect(row).toHaveFocus();
    fireEvent.keyDown(row, { key: "ContextMenu", code: "ContextMenu" });

    const renameItem = await screen.findByRole("menuitem", {
      name: "Rename Track",
    });
    await waitFor(() => {
      expect(renameItem).toHaveFocus();
    });

    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: /^Mute/ })).toHaveFocus();

    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });
    expect(row).toHaveFocus();

    fireEvent.keyDown(row, { key: "F10", code: "F10", shiftKey: true });
    await waitFor(() => {
      expect(
        screen.getByRole("menuitem", { name: "Rename Track" }),
      ).toHaveFocus();
    });
    await user.keyboard("{Enter}");

    const renameInput = await screen.findByRole("textbox", {
      name: `Rename ${track.name}`,
    });
    expect(renameInput).toHaveFocus();
  });

  it("exposes the track context menu to the UI SDK agent", async () => {
    const { dispatch, track } = renderTrackRow();

    const components = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== "more");
    for (const entry of components) {
      expect(
        entry.label,
        `${entry.component} ${entry.ref} has no name`,
      ).toBeTruthy();
    }
    expect(components.map((entry) => entry.label)).toContain(
      `${track.name} track`,
    );

    const result = await agent.act({
      steps: [{ ref: `${track.name} track`, action: "press", args: ["Mute"] }],
    });
    expect(result.ok, result.error?.message).toBe(true);
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_TRACK_MUTE",
      trackId: track.id,
      mute: true,
    });
  });
});
