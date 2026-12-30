// @vitest-environment jsdom
import "../../../../test/setup-react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TrackAutomationPopover } from "./TrackAutomationPopover";
import { useAutomationLaneUi } from "@/hooks/useAutomationLaneUi";
import type { StoreAction, Track } from "@composer/song";
import { createPluginInsert, createTrackInsert, type PluginKnob } from "@composer/song/track-inserts";
import { createMidiTrackFixture } from "./track-insert-test-fixtures";
import { getAutomationLaneUiSnapshot, resetAutomationLaneUiStoreForTests } from "@/lib/editor/automation-lane-ui-store";
import { plugins } from "@/lib/audio/plugins";
import { upsertAutomationPoint } from "@composer/song/track-automation";

vi.mock("@/lib/audio/audio-engine", () => ({
  audioEngine: {
    getCurrentBeat: () => 4,
  },
  onPluginChange: vi.fn(),
  openPlugin: vi.fn(),
}));

const listPluginKnobs = vi.hoisted(() => vi.fn<() => Promise<PluginKnob[]>>());
vi.mock("@/lib/audio/plugin-workbench", () => ({ listPluginKnobs }));

vi.mock("@/hooks/useArrangementSession", () => ({
  useArrangementSession: () => ({ snapMode: "1/16" as const }),
}));

/** The popover as a track row shows it, following the lane that is open. */
function TrackPopover({ track, dispatch }: { track: Track; dispatch: (action: StoreAction) => void }) {
  const laneUi = useAutomationLaneUi();
  return (
    <TrackAutomationPopover
      channel={track}
      project={{ lengthBars: 4, timeSignature: { beatsPerBar: 4, beatUnit: 4 } }}
      dispatch={dispatch}
      automationUi={laneUi}
    />
  );
}

describe("TrackAutomationPopover", () => {
  beforeEach(() => {
    resetAutomationLaneUiStoreForTests();
  });

  it("shows volume lane controls and hides on request", async () => {
    const user = userEvent.setup();
    const dispatch = vi.fn();
    const track = createMidiTrackFixture();

    render(
      <TrackPopover track={track} dispatch={dispatch} />,
    );

    await user.click(screen.getByRole("button", { name: /automation/i }));
    expect(screen.queryByRole("button", { name: "Hide lane" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Volume" }));
    expect(getAutomationLaneUiSnapshot()).toMatchObject({
      visible: true,
      channelId: track.id,
      target: "track.volume",
    });
    await user.click(screen.getByRole("button", { name: /Hide lane/i }));
    expect(getAutomationLaneUiSnapshot()).toEqual({ visible: false });
    expect(screen.getByRole("button", { name: "Volume" })).toHaveFocus();
  });

  it("adds a point at playhead and selects the lane", async () => {
    const user = userEvent.setup();
    const dispatch = vi.fn();
    const track = createMidiTrackFixture();

    render(
      <TrackPopover track={track} dispatch={dispatch} />,
    );

    await user.click(screen.getByRole("button", { name: /automation/i }));
    await user.click(screen.getByRole("button", { name: "Volume" }));
    await user.click(screen.getByRole("button", { name: "Add point at playhead" }));

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "UPSERT_TRACK_AUTOMATION_POINT",
        target: "track.volume",
        point: expect.objectContaining({ beat: 4, value: track.volume }),
      }),
    );
    expect(getAutomationLaneUiSnapshot()).toMatchObject({
      visible: true,
      target: "track.volume",
    });
  });

  it("lists the settings of each device that can change over time", async () => {
    const user = userEvent.setup();
    const dispatch = vi.fn();
    const track = createMidiTrackFixture({
      inserts: [
        { ...createTrackInsert("filter", "a"), highCutHz: 500 },
        createTrackInsert("filter", "b"),
        createTrackInsert("reverb", "c"),
      ],
    });
    render(<TrackPopover track={track} dispatch={dispatch} />);

    await user.click(screen.getByRole("button", { name: /automation/i }));
    const settings = (device: string) =>
      within(screen.getByRole("group", { name: device }))
        .getAllByRole("button")
        .map((button) => button.textContent);
    expect(settings("Filter")).toEqual(["Low cut", "High cut", "Resonance"]);
    expect(settings("Filter 2")).toEqual(settings("Filter"));
    expect(settings("Reverb")).toEqual(["Amount"]);

    await user.click(within(screen.getByRole("group", { name: "Filter" })).getByText("High cut"));
    await user.click(screen.getByRole("button", { name: "Add point at playhead" }));
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        target: "insert:filter:highCutHz:a",
        point: expect.objectContaining({ beat: 4, value: 500 }),
      }),
    );
  });

  describe("with a plugin", () => {
    const echo = createPluginInsert("Echo", "echo");
    const time = { id: 1, name: "Time", value: 0.5 };
    const feedback = { id: 2, name: "Feedback", value: 0.25 };
    const place = { channelId: "", insertId: "echo" };

    /** Keeps the knob that is chosen, as the song does. */
    function Harness({ onDispatch }: { onDispatch: (action: StoreAction) => void }) {
      const [knobs, setKnobs] = useState<PluginKnob[]>([]);
      const track = createMidiTrackFixture({ inserts: [{ ...echo, knobs }] });
      place.channelId = track.id;
      const dispatch = (action: StoreAction) => {
        onDispatch(action);
        if (action.type === "ADD_PLUGIN_KNOB") setKnobs([action.knob]);
      };
      return <TrackPopover track={track} dispatch={dispatch} />;
    }

    const openPicker = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(screen.getByRole("button", { name: /automation/i }));
      await user.click(screen.getByRole("button", { name: "Choose a knob…" }));
    };
    const knobsIn = (part: string) =>
      within(screen.getByRole("group", { name: part })).getAllByRole("button").map((button) => button.textContent);

    beforeEach(() => plugins.setAvailable([{ name: "Echo", path: "/Echo.vst3", kind: "effect" }]));
    afterEach(() => plugins.setAvailable([]));

    it("has a knob chosen from all it has, and shows its curve", async () => {
      const user = userEvent.setup();
      const dispatch = vi.fn();
      listPluginKnobs.mockResolvedValue([time, feedback]);
      render(<Harness onDispatch={dispatch} />);
      plugins.noteTurned(place, "Echo", [feedback.id]);
      await openPicker(user);
      const search = await screen.findByRole("textbox", { name: "Search the knobs of Echo" });
      expect(search).toHaveFocus();
      expect(await screen.findByRole("group", { name: "Turned last" })).toBeVisible();
      expect([knobsIn("Turned last"), knobsIn("Others")]).toEqual([["Feedback"], ["Time"]]);

      await user.type(search, "zither");
      expect(await screen.findByText("No knob has that name.")).toBeVisible();
      await user.clear(search);
      await user.type(search, "tim");
      await user.click(await screen.findByRole("button", { name: "Time" }));
      expect(dispatch).toHaveBeenCalledExactlyOnceWith({
        type: "ADD_PLUGIN_KNOB", channelId: place.channelId, insertId: "echo", knob: time,
      });
      expect(getAutomationLaneUiSnapshot()).toMatchObject({ visible: true, target: "knob:1:echo" });
      expect(within(screen.getByRole("group", { name: "Echo" })).getByRole("button", { name: "Time" })).toHaveFocus();
      expect(screen.getByRole("button", { name: /Echo: Time automation/, hidden: true })).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Remove knob" }));
      expect(dispatch).toHaveBeenLastCalledWith({
        type: "REMOVE_PLUGIN_KNOB", channelId: place.channelId, insertId: "echo", knobId: time.id,
      });
      expect(getAutomationLaneUiSnapshot()).toEqual({ visible: false });
    });

    it("takes a knob as it is by the time it is chosen, and none once the track is locked", async () => {
      const user = userEvent.setup();
      const dispatch = vi.fn();
      const track = createMidiTrackFixture({ inserts: [echo] });
      listPluginKnobs.mockResolvedValue([time]);
      const { rerender } = render(<TrackPopover track={track} dispatch={dispatch} />);
      await openPicker(user);
      await screen.findByRole("button", { name: "Time" });
      listPluginKnobs.mockResolvedValue([{ ...time, value: 0.75 }]);
      rerender(<TrackPopover track={{ ...track, inserts: [{ ...echo, state: "changed" }] }} dispatch={dispatch} />);
      await user.click(screen.getByRole("button", { name: "Time" }));
      await vi.waitFor(() =>
        expect(dispatch).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ type: "ADD_PLUGIN_KNOB", knob: { ...time, value: 0.75 } }),
        ),
      );

      resetAutomationLaneUiStoreForTests();
      await user.click(await screen.findByRole("button", { name: "Choose a knob…" }));
      await screen.findByRole("button", { name: "Time" });
      rerender(<TrackPopover track={{ ...track, inserts: [echo], locked: true }} dispatch={dispatch} />);
      await user.click(screen.getByRole("button", { name: "Time" }));
      expect(dispatch).toHaveBeenCalledOnce();
      expect(getAutomationLaneUiSnapshot()).toEqual({ visible: false });
    });

    it.each<[string, () => Promise<void>, (track: Track) => Track]>([
      ["someone goes back", () => userEvent.click(screen.getByRole("button", { name: "Back" })), (track) => track],
      [
        "another plugin takes its place",
        async () => {},
        (track) => ({ ...track, inserts: [createPluginInsert("Other", "echo")] }),
      ],
    ])("adds no knob when %s while it is read again", async (_, act, change) => {
      const user = userEvent.setup();
      const dispatch = vi.fn();
      const track = createMidiTrackFixture({ inserts: [echo] });
      const changed = { ...track, inserts: [{ ...echo, state: "changed" }] };
      listPluginKnobs.mockResolvedValue([time]);
      const { rerender } = render(<TrackPopover track={track} dispatch={dispatch} />);
      await openPicker(user);
      await screen.findByRole("button", { name: "Time" });
      const reading = Promise.withResolvers<PluginKnob[]>();
      listPluginKnobs.mockReturnValue(reading.promise);
      rerender(<TrackPopover track={changed} dispatch={dispatch} />);
      await user.click(screen.getByRole("button", { name: "Time" }));
      await act();
      rerender(<TrackPopover track={change(changed)} dispatch={dispatch} />);
      reading.resolve([time]);
      await screen.findByRole("button", { name: "Volume" });
      expect(dispatch).not.toHaveBeenCalled();
      expect(getAutomationLaneUiSnapshot()).toEqual({ visible: false });
    });

    it("says why its knobs can't be read, and goes back", async () => {
      const user = userEvent.setup();
      listPluginKnobs.mockRejectedValue(new Error("no licence"));
      render(<Harness onDispatch={vi.fn()} />);
      await openPicker(user);
      expect(await screen.findByRole("alert")).toHaveTextContent("Echo can’t be read: no licence.");
      await user.click(screen.getByRole("button", { name: "Back" }));
      expect(screen.getByRole("button", { name: "Choose a knob…" })).toHaveFocus();
    });
  });

  it("reuses an existing point id when adding at playhead on the same beat", async () => {
    const user = userEvent.setup();
    const dispatch = vi.fn();
    let track = createMidiTrackFixture();
    const upserted = upsertAutomationPoint({
      automation: track.automation,
      target: "track.volume",
      point: { id: "p-existing", beat: 4, value: 0.4 },
      projectEndBeat: 16,
    });
    track = { ...track, automation: upserted.automation };

    render(
      <TrackPopover track={track} dispatch={dispatch} />,
    );

    await user.click(screen.getByRole("button", { name: /automation/i }));
    await user.click(screen.getByRole("button", { name: /^Volume/ }));
    await user.click(screen.getByRole("button", { name: "Add point at playhead" }));

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "UPSERT_TRACK_AUTOMATION_POINT",
        point: expect.objectContaining({ id: "p-existing", beat: 4 }),
      }),
    );
    expect(getAutomationLaneUiSnapshot()).toMatchObject({
      selectedPointIds: ["p-existing"],
    });
  });

  it("allows locked tracks to show a read-only lane", async () => {
    const user = userEvent.setup();
    const dispatch = vi.fn();
    const track = createMidiTrackFixture({ locked: true });

    render(
      <TrackPopover track={track} dispatch={dispatch} />,
    );

    await user.click(screen.getByRole("button", { name: /automation/i }));
    await user.click(screen.getByRole("button", { name: "Volume" }));
    expect(getAutomationLaneUiSnapshot()).toMatchObject({
      visible: true,
      target: "track.volume",
    });
    expect(screen.getByRole("button", { name: "Add point at playhead" })).toBeDisabled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("focuses first target when unlocked, focuses read-only note when locked, and returns focus on Escape", async () => {
    const user = userEvent.setup();
    const track = createMidiTrackFixture();

    const { rerender } = render(
      <TrackPopover track={track} dispatch={vi.fn()} />,
    );

    const trigger = screen.getByRole("button", { name: /automation/i });
    trigger.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Volume" })).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    rerender(
      <TrackPopover track={createMidiTrackFixture({ locked: true })} dispatch={vi.fn()} />,
    );

    trigger.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("note")).toHaveFocus();
  });
});
