// @vitest-environment jsdom
import "../../../../test/setup-react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { TrackAutomationPopover } from "./TrackAutomationPopover";
import { useAutomationLaneUi } from "@/hooks/useAutomationLaneUi";
import type { StoreAction, Track } from "@/lib/project";
import { createTrackInsert } from "@composer/desktop/shared/track-inserts";
import { createMidiTrackFixture } from "./track-insert-test-fixtures";
import { getAutomationLaneUiSnapshot, resetAutomationLaneUiStoreForTests } from "@/lib/editor/automation-lane-ui-store";
import { upsertAutomationPoint } from "@composer/desktop/shared/track-automation";

vi.mock("@/lib/audio/playback-engine", () => ({
  playbackEngine: {
    getCurrentBeat: () => 4,
  },
}));

vi.mock("@/hooks/useArrangementSession", () => ({
  useArrangementSession: () => ({ snapMode: "1/16" as const }),
}));

/** The popover as a track row shows it, following the lane that is open. */
function TrackPopover({ track, dispatch }: { track: Track; dispatch: (action: StoreAction) => void }) {
  const laneUi = useAutomationLaneUi();
  return (
    <TrackAutomationPopover
      track={track}
      project={{ lengthBars: 4, timeSignature: { beatsPerBar: 4, beatUnit: 4 } }}
      dispatch={dispatch}
      activeTarget={laneUi.visible ? laneUi.target : null}
      isLaneVisible={laneUi.visible && laneUi.trackId === track.id}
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
      trackId: track.id,
      target: "track.volume",
    });
    await user.click(screen.getByRole("button", { name: /Hide lane/i }));
    expect(getAutomationLaneUiSnapshot()).toEqual({ visible: false });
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

  it("disables mutations for locked tracks", async () => {
    const user = userEvent.setup();
    const dispatch = vi.fn();
    const track = createMidiTrackFixture({ locked: true });

    render(
      <TrackPopover track={track} dispatch={dispatch} />,
    );

    await user.click(screen.getByRole("button", { name: /automation/i }));
    expect(screen.getByText(/read-only/i)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Volume" }));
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
