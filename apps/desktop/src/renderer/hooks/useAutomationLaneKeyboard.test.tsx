// @vitest-environment jsdom
import "../../test/setup-react";
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { useAutomationLaneKeyboard } from "./useAutomationLaneKeyboard";
import { createMidiTrackFixture } from "@/components/editor/track-list/track-insert-test-fixtures";
import {
  resetAutomationLaneUiStoreForTests,
  showAutomationLane,
} from "@/lib/editor/automation-lane-ui-store";
import { upsertAutomationPoint } from "@composer/song/track-automation";

describe("useAutomationLaneKeyboard", () => {
  beforeEach(() => {
    resetAutomationLaneUiStoreForTests();
  });

  it("dispatches one batch move for multi-point beat nudges", () => {
    let track = createMidiTrackFixture({ id: "trk-test" });
    let automation = track.automation;
    automation = upsertAutomationPoint({
      automation,
      target: "track.volume",
      point: { id: "p1", beat: 2, value: 0.5 },
      projectEndBeat: 16,
    }).automation;
    automation = upsertAutomationPoint({
      automation,
      target: "track.volume",
      point: { id: "p2", beat: 4, value: 1 },
      projectEndBeat: 16,
    }).automation;
    track = { ...track, automation };
    showAutomationLane(track.id, "track.volume", ["p1", "p2"]);

    const dispatch = vi.fn();
    const { result } = renderHook(() =>
      useAutomationLaneKeyboard({
        channel: track,
        target: "track.volume",
        dispatch,
        snapMode: "1/16",
        beatsPerBar: 4,
        maxBeat: 16,
        selectedPointIds: ["p1", "p2"],
      }),
    );

    const prevented = vi.fn();
    const stopped = vi.fn();
    result.current.handleKeyDown({
      key: "ArrowRight",
      shiftKey: false,
      preventDefault: prevented,
      stopPropagation: stopped,
    } as unknown as React.KeyboardEvent<HTMLElement>);

    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0]?.[0]).toMatchObject({
      type: "MOVE_TRACK_AUTOMATION_POINTS",
      moves: [
        { pointId: "p1", beat: 2.25, value: 0.5 },
        { pointId: "p2", beat: 4.25, value: 1 },
      ],
    });
    expect(prevented).toHaveBeenCalled();
  });

  it.each([
    ["ArrowRight", "1/16", [2.25, 2.3]],
    ["Home", "1/16", [0, 0.05]],
    ["End", "1/16", [15.95, 16]],
    ["ArrowRight", "bar", [8, 8.05]],
  ] as const)("keeps points apart on %s with %s snap", (key, snapMode, expected) => {
    let track = createMidiTrackFixture({ id: "trk-test" });
    for (const [id, beat] of [["p1", 2.05], ["p2", 2.1]] as const) {
      const { automation } = upsertAutomationPoint({
        automation: track.automation,
        target: "track.volume",
        point: { id, beat, value: 0.5 },
        projectEndBeat: 16,
      });
      track = { ...track, automation };
    }
    showAutomationLane(track.id, "track.volume", ["p1", "p2"]);
    const dispatch = vi.fn();
    const { result } = renderHook(() =>
      useAutomationLaneKeyboard({
        channel: track,
        target: "track.volume",
        dispatch,
        snapMode,
        beatsPerBar: 4,
        maxBeat: 16,
        selectedPointIds: ["p1", "p2"],
      }),
    );
    result.current.handleKeyDown({
      key,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    } as unknown as React.KeyboardEvent<HTMLElement>);

    const beats = dispatch.mock.calls[0]![0].moves.map(({ beat }: { beat: number }) => beat);
    expect(beats[0]).toBeCloseTo(expected[0]);
    expect(beats[1]).toBeCloseTo(expected[1]);
  });

  it("keeps Delete from reaching the track when no point is selected", () => {
    const track = createMidiTrackFixture({ id: "trk-test" });
    showAutomationLane(track.id, "track.volume");
    const dispatch = vi.fn();
    const { result } = renderHook(() =>
      useAutomationLaneKeyboard({
        channel: track,
        target: "track.volume",
        dispatch,
        snapMode: "1/16",
        beatsPerBar: 4,
        maxBeat: 16,
        selectedPointIds: [],
      }),
    );
    const stopPropagation = vi.fn();
    result.current.handleKeyDown({
      key: "Delete",
      preventDefault: vi.fn(),
      stopPropagation,
    } as unknown as React.KeyboardEvent<HTMLElement>);
    expect(stopPropagation).toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });
});
