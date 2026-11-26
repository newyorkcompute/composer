// @vitest-environment jsdom
import "../../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { TrackAutomationPopover } from "./TrackAutomationPopover";
import { createMidiTrackFixture } from "./track-insert-test-fixtures";
import { getAutomationLaneUiSnapshot, resetAutomationLaneUiStoreForTests } from "@/lib/editor/automation-lane-ui-store";
import { upsertAutomationPoint } from "@composer/desktop/shared/track-automation";

vi.mock("@/lib/audio/playback-engine", () => ({
  playbackEngine: {
    getCurrentBeat: () => 4,
  },
}));

vi.mock("@/hooks/useArrangementSession", () => ({
  useArrangementSession: () => ({ snapMode: "quarter-beat" as const }),
}));

describe("TrackAutomationPopover", () => {
  beforeEach(() => {
    resetAutomationLaneUiStoreForTests();
  });

  it("shows volume lane controls and hides on request", async () => {
    const user = userEvent.setup();
    const dispatch = vi.fn();
    const track = createMidiTrackFixture();

    render(
      <TooltipProvider>
        <TrackAutomationPopover
          track={track}
          project={{ lengthBars: 4, timeSignature: { beatsPerBar: 4, beatUnit: 4 } }}
          dispatch={dispatch}
          activeTarget={null}
          isLaneVisible={false}
        />
      </TooltipProvider>,
    );

    await user.click(screen.getByRole("button", { name: /automation/i }));
    await user.click(screen.getByRole("button", { name: /Show Volume/i }));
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
      <TooltipProvider>
        <TrackAutomationPopover
          track={track}
          project={{ lengthBars: 4, timeSignature: { beatsPerBar: 4, beatUnit: 4 } }}
          dispatch={dispatch}
          activeTarget={null}
          isLaneVisible={false}
        />
      </TooltipProvider>,
    );

    await user.click(screen.getByRole("button", { name: /automation/i }));
    await user.click(screen.getAllByRole("button", { name: /Add point at playhead/i })[0]!);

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
      <TooltipProvider>
        <TrackAutomationPopover
          track={track}
          project={{ lengthBars: 4, timeSignature: { beatsPerBar: 4, beatUnit: 4 } }}
          dispatch={dispatch}
          activeTarget={null}
          isLaneVisible={false}
        />
      </TooltipProvider>,
    );

    await user.click(screen.getByRole("button", { name: /automation/i }));
    await user.click(screen.getAllByRole("button", { name: /Add point at playhead/i })[0]!);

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
      <TooltipProvider>
        <TrackAutomationPopover
          track={track}
          project={{ lengthBars: 4, timeSignature: { beatsPerBar: 4, beatUnit: 4 } }}
          dispatch={dispatch}
          activeTarget={null}
          isLaneVisible={false}
        />
      </TooltipProvider>,
    );

    await user.click(screen.getByRole("button", { name: /automation/i }));
    await user.click(screen.getByRole("button", { name: /Show Volume/i }));
    expect(getAutomationLaneUiSnapshot()).toMatchObject({
      visible: true,
      target: "track.volume",
    });
    expect(screen.getAllByRole("button", { name: /Add point at playhead/i })[0]).toBeDisabled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("disables mutations for locked tracks", async () => {
    const user = userEvent.setup();
    const dispatch = vi.fn();
    const track = createMidiTrackFixture({ locked: true });

    render(
      <TooltipProvider>
        <TrackAutomationPopover
          track={track}
          project={{ lengthBars: 4, timeSignature: { beatsPerBar: 4, beatUnit: 4 } }}
          dispatch={dispatch}
          activeTarget={null}
          isLaneVisible={false}
        />
      </TooltipProvider>,
    );

    await user.click(screen.getByRole("button", { name: /automation/i }));
    expect(screen.getByText(/read-only/i)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /Add point at playhead/i })[0]).toBeDisabled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("focuses first target when unlocked, focuses read-only note when locked, and returns focus on Escape", async () => {
    const user = userEvent.setup();
    const track = createMidiTrackFixture();

    const { rerender } = render(
      <TooltipProvider>
        <TrackAutomationPopover
          track={track}
          project={{ lengthBars: 4, timeSignature: { beatsPerBar: 4, beatUnit: 4 } }}
          dispatch={vi.fn()}
          activeTarget={null}
          isLaneVisible={false}
        />
      </TooltipProvider>,
    );

    const trigger = screen.getByRole("button", { name: /automation/i });
    trigger.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: /Show Volume/i })).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    rerender(
      <TooltipProvider>
        <TrackAutomationPopover
          track={createMidiTrackFixture({ locked: true })}
          project={{ lengthBars: 4, timeSignature: { beatsPerBar: 4, beatUnit: 4 } }}
          dispatch={vi.fn()}
          activeTarget={null}
          isLaneVisible={false}
        />
      </TooltipProvider>,
    );

    trigger.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("note")).toHaveFocus();
  });
});
