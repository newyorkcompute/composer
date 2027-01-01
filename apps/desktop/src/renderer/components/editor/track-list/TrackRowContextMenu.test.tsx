// @vitest-environment jsdom
import "../../../../test/setup-react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createAgent } from "@ui-sdk/react/agent";
import type { MidiTrack } from "@composer/song";
import { describe, expect, it, vi } from "vitest";
import { plugins } from "@/lib/audio/plugins";
import { TrackRow } from "./TrackRow";
import { createMidiTrackFixture } from "./track-insert-test-fixtures";

const agent = createAgent();

const openPlugin = vi.hoisted(() => vi.fn());
vi.mock("@/lib/audio/audio-engine", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  openPlugin,
}));

vi.mock("@/hooks/useArrangementSession", () => ({
  useArrangementSession: () => ({ snapMode: "1/16" as const }),
}));

const { countFeature } = vi.hoisted(() => ({ countFeature: vi.fn() }));
vi.mock("@/lib/count-feature", () => ({ countFeature }));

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

  const row = (changes: typeof overrides) => (
    <TrackRow
      track={track}
      index={0}
      isSelected={false}
      isDragging={false}
      isAudible
      accentColor="var(--track-0)"
      trackRowHeight={48}
      dispatch={dispatch}
      onSelectTrack={onSelectTrack}
      onOpenTrack={onOpenTrack}
      onOpenDevices={vi.fn()}
      onBeginTrackDrag={vi.fn()}
      automationUi={automationHidden}
      project={projectFixture}
      {...overrides}
      {...changes}
    />
  );
  const view = render(row({}));
  const rerenderWith = (changes: typeof overrides) => view.rerender(row(changes));

  return { dispatch, onSelectTrack, onOpenTrack, track, rerenderWith, ...view };
}

describe("TrackRowContextMenu", () => {
  it("opens on right-click, selects the track, and dispatches Mute, Solo, and Delete", async () => {
    const user = userEvent.setup();
    const { dispatch, onSelectTrack, track } = renderTrackRow();

    const row = screen.getByRole("group", { name: `${track.name} track` });
    await user.pointer({ target: row, keys: "[MouseRight]" });

    expect(onSelectTrack).toHaveBeenCalledWith(track.id);
    expect(
      await screen.findByRole("menu", { name: `${track.name} track actions` }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("menuitem", { name: /^Mute/ }));
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_TRACK_MUTE",
      trackIds: [track.id],
      mute: true,
    });

    await user.pointer({ target: row, keys: "[MouseRight]" });
    await screen.findByRole("menu", { name: `${track.name} track actions` });
    await user.click(screen.getByRole("menuitem", { name: /^Solo/ }));
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_CHANNEL_SOLO",
      channelIds: [track.id],
      solo: true,
    });

    await user.pointer({ target: row, keys: "[MouseRight]" });
    await screen.findByRole("menu", { name: `${track.name} track actions` });
    await user.click(screen.getByRole("menuitem", { name: /^Delete track/ }));
    expect(dispatch).toHaveBeenCalledWith({
      type: "REMOVE_TRACKS",
      trackIds: [track.id],
    });
  });

  it("opens via Shift+F10, navigates with arrows, returns focus on Escape, and focuses rename input", async () => {
    const user = userEvent.setup();
    const { track } = renderTrackRow();

    const row = screen.getByRole("group", { name: `${track.name} track` });
    row.focus();
    expect(row).toHaveFocus();
    fireEvent.keyDown(row, { key: "ContextMenu", code: "ContextMenu" });

    const reassignItem = await screen.findByRole("menuitem", {
      name: "Reassign track",
    });
    await waitFor(() => {
      expect(reassignItem).toHaveFocus();
    });

    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "New audio track" })).toHaveFocus();

    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });
    expect(row).toHaveFocus();

    fireEvent.keyDown(row, { key: "F10", code: "F10", shiftKey: true });
    await waitFor(() => {
      expect(screen.getByRole("menuitem", { name: "Reassign track" })).toHaveFocus();
    });
    await user.keyboard(
      "{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}",
    );
    expect(screen.getByRole("menuitem", { name: "Rename track" })).toHaveFocus();
    await user.keyboard("{Enter}");

    const renameInput = await screen.findByRole("textbox", {
      name: `Rename ${track.name}`,
    });
    expect(renameInput).toHaveFocus();
  });

  it("creates, duplicates, and deletes unused tracks from the header menu", async () => {
    const user = userEvent.setup();
    const onCreateTrack = vi.fn();
    const onDuplicateTrack = vi.fn();
    const onDeleteUnusedTracks = vi.fn();
    const { track } = renderTrackRow({
      onCreateTrack,
      onDuplicateTrack,
      onDeleteUnusedTracks,
      unusedTrackCount: 2,
    });

    const row = screen.getByRole("group", { name: `${track.name} track` });
    await user.pointer({ target: row, keys: "[MouseRight]" });
    await user.click(screen.getByRole("menuitem", { name: "New audio track" }));
    expect(onCreateTrack).toHaveBeenCalledWith(track.id, "audio");

    await user.pointer({ target: row, keys: "[MouseRight]" });
    await user.click(screen.getByRole("menuitem", { name: "New MIDI track" }));
    expect(onCreateTrack).toHaveBeenCalledWith(track.id, "midi");

    await user.pointer({ target: row, keys: "[MouseRight]" });
    await user.click(
      screen.getByRole("menuitem", { name: /^New track with the same settings$/ }),
    );
    expect(onDuplicateTrack).toHaveBeenCalledWith(track.id, false);

    await user.pointer({ target: row, keys: "[MouseRight]" });
    await user.click(
      screen.getByRole("menuitem", {
        name: "New track with the same settings and content",
      }),
    );
    expect(onDuplicateTrack).toHaveBeenCalledWith(track.id, true);

    await user.pointer({ target: row, keys: "[MouseRight]" });
    await user.click(screen.getByRole("menuitem", { name: "Delete unused tracks" }));
    expect(onDeleteUnusedTracks).toHaveBeenCalledOnce();
  });

  it("bounces a track that has clips", async () => {
    const user = userEvent.setup();
    const onBounceTrack = vi.fn();
    const { track, rerenderWith } = renderTrackRow({ onBounceTrack });
    const row = screen.getByRole("group", { name: `${track.name} track` });
    const openItem = async () => {
      await user.pointer({ target: row, keys: "[MouseRight]" });
      return screen.findByRole("menuitem", { name: "Bounce in place" });
    };
    expect(await openItem()).toHaveAttribute("aria-disabled", "true");
    await user.keyboard("{Escape}");

    const clip = { id: "c", trackId: track.id, name: "Notes", startBeat: 0, durationBeats: 4 };
    rerenderWith({ track: { ...track, clips: [{ ...clip, notes: [], locked: false }] } as MidiTrack });
    await user.click(await openItem());
    expect(onBounceTrack).toHaveBeenCalledExactlyOnceWith(track.id);
  });

  it("disables unused-track deletion when every track has clips", async () => {
    const user = userEvent.setup();
    const { track } = renderTrackRow({ unusedTrackCount: 0 });
    const row = screen.getByRole("group", { name: `${track.name} track` });
    await user.pointer({ target: row, keys: "[MouseRight]" });
    expect(screen.getByRole("menuitem", { name: "Delete unused tracks" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("reassigns a MIDI instrument from the submenu", async () => {
    const user = userEvent.setup();
    const { dispatch, track } = renderTrackRow();
    const row = screen.getByRole("group", { name: `${track.name} track` });
    await user.pointer({ target: row, keys: "[MouseRight]" });
    const reassign = await screen.findByRole("menuitem", { name: "Reassign track" });
    reassign.focus();
    await user.keyboard("{ArrowRight}");
    await user.click(await screen.findByRole("menuitem", { name: "Basic Kit" }));
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_TRACK_INSTRUMENT",
      trackId: track.id,
      instrumentId: "drum-kit",
    });
  });

  it("offers installed plugins, opens the chosen one, and shows one that is missing", async () => {
    plugins.setAvailable([{ name: "Serum", path: "/Serum.vst3", kind: "instrument" }]);
    const user = userEvent.setup();
    const { dispatch, track, rerenderWith } = renderTrackRow({ trackRowHeight: 80 });
    await user.click(screen.getByRole("combobox", { name: `${track.name} instrument` }));
    await user.click(await screen.findByRole("option", { name: "Serum" }));
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_TRACK_PLUGIN",
      trackId: track.id,
      plugin: { name: "Serum" },
    });
    expect(openPlugin).toHaveBeenCalledExactlyOnceWith({ channelId: track.id });

    rerenderWith({ track: { ...track, plugin: { name: "Serum" } } as MidiTrack });
    await user.click(screen.getByRole("button", { name: `Open Serum for ${track.name}` }));
    expect(openPlugin).toHaveBeenCalledTimes(2);

    const trackRow = screen.getByRole("group", { name: `${track.name} track` });
    await user.pointer({ target: trackRow, keys: "[MouseRight]" });
    await user.click(await screen.findByRole("menuitem", { name: "Open Serum" }));
    expect(openPlugin).toHaveBeenCalledTimes(3);

    expect(countFeature).toHaveBeenCalledExactlyOnceWith("instrument plugin");

    act(() => plugins.setAvailable([]));
    expect(screen.queryByRole("button", { name: /^Open Serum/ })).toBeNull();
    expect(screen.getByRole("combobox")).toHaveTextContent("Serum (not available)");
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
      trackIds: [track.id],
      mute: true,
    });
  });
});
