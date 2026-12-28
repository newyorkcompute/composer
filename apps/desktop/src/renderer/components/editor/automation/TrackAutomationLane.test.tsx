// @vitest-environment jsdom
import "../../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { TrackAutomationLane } from "./TrackAutomationLane";
import { createMidiTrackFixture } from "../track-list/track-insert-test-fixtures";
import {
  getAutomationLaneUiSnapshot,
  resetAutomationLaneUiStoreForTests,
  showAutomationLane,
} from "@/lib/editor/automation-lane-ui-store";
import { upsertAutomationPoint } from "@composer/song/track-automation";

function mockLaneLayout(element: HTMLElement) {
  element.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      width: 400,
      height: 48,
      right: 400,
      bottom: 48,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
}

describe("TrackAutomationLane", () => {
  beforeEach(() => {
    resetAutomationLaneUiStoreForTests();
  });

  it("creates a point on double-click and selects it", () => {
    const dispatch = vi.fn();
    const track = createMidiTrackFixture();

    render(
      <TrackAutomationLane
        channel={track}
        target="track.volume"
        projectEndBeat={16}
        pixelsPerBeat={20}
        trackRowHeight={48}
        snapMode="1/16"
        beatsPerBar={4}
        dispatch={dispatch}
        selectedPointIds={[]}
      />,
    );

    const lane = screen.getByTestId("automation-lane-overlay");
    mockLaneLayout(lane);

    fireEvent.doubleClick(lane, { clientX: 80, clientY: 24 });

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "UPSERT_TRACK_AUTOMATION_POINT",
        target: "track.volume",
        point: expect.objectContaining({ beat: 4 }),
      }),
    );
  });

  it("ignores a double-click that began before the lane opened", () => {
    const dispatch = vi.fn();
    render(
      <TrackAutomationLane
        channel={createMidiTrackFixture()}
        target="track.volume"
        projectEndBeat={16}
        pixelsPerBeat={20}
        trackRowHeight={48}
        snapMode="1/16"
        beatsPerBar={4}
        dispatch={dispatch}
        selectedPointIds={[]}
      />,
    );
    const lane = screen.getByTestId("automation-lane-overlay");
    mockLaneLayout(lane);

    fireEvent.mouseDown(lane, { detail: 2 });
    fireEvent.doubleClick(lane, { clientX: 80, clientY: 24 });
    expect(dispatch).not.toHaveBeenCalled();

    fireEvent.mouseDown(lane, { detail: 1 });
    fireEvent.mouseDown(lane, { detail: 2 });
    fireEvent.doubleClick(lane, { clientX: 80, clientY: 24 });
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it("updates an existing point value when double-clicking the same beat", () => {
    const dispatch = vi.fn();
    let track = createMidiTrackFixture();
    const upserted = upsertAutomationPoint({
      automation: track.automation,
      target: "track.volume",
      point: { id: "p-existing", beat: 4, value: 1 },
      projectEndBeat: 16,
    });
    track = { ...track, automation: upserted.automation };
    showAutomationLane(track.id, "track.volume");

    render(
      <TrackAutomationLane
        channel={track}
        target="track.volume"
        projectEndBeat={16}
        pixelsPerBeat={20}
        trackRowHeight={48}
        snapMode="1/16"
        beatsPerBar={4}
        dispatch={dispatch}
        selectedPointIds={[]}
      />,
    );

    const lane = screen.getByTestId("automation-lane-overlay");
    mockLaneLayout(lane);
    fireEvent.doubleClick(lane, { clientX: 80, clientY: 12 });

    expect(dispatch).toHaveBeenCalledWith({
      type: "UPSERT_TRACK_AUTOMATION_POINT",
      channelId: track.id,
      target: "track.volume",
      point: expect.objectContaining({ id: "p-existing", beat: 4 }),
    });
    expect(getAutomationLaneUiSnapshot()).toMatchObject({
      selectedPointIds: ["p-existing"],
    });
  });

  it("deletes selected points from keyboard", async () => {
    const dispatch = vi.fn();
    let track = createMidiTrackFixture();
    const upserted = upsertAutomationPoint({
      automation: track.automation,
      target: "track.volume",
      point: { id: "p1", beat: 2, value: 1 },
      projectEndBeat: 16,
    });
    track = { ...track, automation: upserted.automation };
    showAutomationLane(track.id, "track.volume", ["p1"]);

    render(
      <TrackAutomationLane
        channel={track}
        target="track.volume"
        projectEndBeat={16}
        pixelsPerBeat={20}
        trackRowHeight={48}
        snapMode="1/16"
        beatsPerBar={4}
        dispatch={dispatch}
        selectedPointIds={["p1"]}
      />,
    );

    const lane = screen.getByTestId("automation-lane-overlay");
    lane.focus();
    await userEvent.keyboard("{Delete}");

    expect(dispatch).toHaveBeenCalledWith({
      type: "DELETE_TRACK_AUTOMATION_POINTS",
      channelId: track.id,
      target: "track.volume",
      pointIds: ["p1"],
    });
  });
});
