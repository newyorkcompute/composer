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
import { upsertAutomationPoint } from "@composer/desktop/shared/track-automation";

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
        track,
        target: "track.volume",
        dispatch,
        snapMode: "quarter-beat",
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
});
