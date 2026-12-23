// @vitest-environment jsdom
import "../../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createTrackInsert } from "@composer/desktop/shared/track-inserts";
import { TrackRow } from "./TrackRow";
import { createMidiTrackFixture } from "./track-insert-test-fixtures";

vi.mock("@/hooks/useArrangementSession", () => ({
  useArrangementSession: () => ({ snapMode: "quarter-beat" as const }),
}));

const automationHidden = { visible: false as const };
const projectFixture = { lengthBars: 4, timeSignature: { beatsPerBar: 4, beatUnit: 4 } };

describe("TrackRow FX interactions", () => {
  it("opens the devices from the FX button, which counts the ones that are on", async () => {
    const user = userEvent.setup();
    const onSelectTrack = vi.fn();
    const onOpenTrack = vi.fn();
    const onOpenDevices = vi.fn();

    render(
      <TrackRow
        track={createMidiTrackFixture({
          inserts: [createTrackInsert("eq"), { ...createTrackInsert("reverb"), bypass: true }],
        })}
        index={0}
        isSelected={false}
        isDragging={false}
        isAudible
        accentColor="var(--track-0)"
        trackRowHeight={48}
        dispatch={vi.fn()}
        onSelectTrack={onSelectTrack}
        onOpenTrack={onOpenTrack}
        onOpenDevices={onOpenDevices}
        onBeginTrackDrag={vi.fn()}
        automationUi={automationHidden}
        project={projectFixture}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Lead devices (1 on)" }));
    expect(onOpenDevices).toHaveBeenCalledExactlyOnceWith("trk-test");
    expect(onOpenTrack).not.toHaveBeenCalled();
  });

  it("changes instrument via SelectField without selecting or opening the row", async () => {
    const user = userEvent.setup();
    const dispatch = vi.fn();
    const onSelectTrack = vi.fn();
    const onOpenTrack = vi.fn();
    const onOpenDevices = vi.fn();

    render(
      <TrackRow
        track={createMidiTrackFixture()}
        index={0}
        isSelected={false}
        isDragging={false}
        isAudible
        accentColor="var(--track-0)"
        trackRowHeight={48}
        dispatch={dispatch}
        onSelectTrack={onSelectTrack}
        onOpenTrack={onOpenTrack}
        onOpenDevices={onOpenDevices}
        onBeginTrackDrag={vi.fn()}
        automationUi={automationHidden}
        project={projectFixture}
      />,
    );

    const instrumentTrigger = screen.getByRole("combobox", {
      name: "Lead instrument",
    });
    await user.click(instrumentTrigger);
    await user.click(screen.getByRole("option", { name: "Piano" }));

    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_TRACK_INSTRUMENT",
      trackId: "trk-test",
      instrumentId: "piano",
    });
    expect(onSelectTrack).not.toHaveBeenCalled();
    expect(onOpenTrack).not.toHaveBeenCalled();
  });
});
