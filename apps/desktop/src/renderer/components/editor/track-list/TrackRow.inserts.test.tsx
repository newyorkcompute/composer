// @vitest-environment jsdom
import "../../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { TrackRow } from "./TrackRow";
import { createMidiTrackFixture } from "./track-insert-test-fixtures";

describe("TrackRow FX interactions", () => {
  it("does not select the row when opening or using the FX popover", async () => {
    const user = userEvent.setup();
    const onSelectTrack = vi.fn();
    const onOpenTrack = vi.fn();

    render(
      <TooltipProvider>
        <TrackRow
          track={createMidiTrackFixture()}
          index={0}
          isSelected={false}
          isAudible
          trackRowHeight={48}
          dispatch={vi.fn()}
          onSelectTrack={onSelectTrack}
          onOpenTrack={onOpenTrack}
        />
      </TooltipProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Lead effects (0 enabled)" }));
    expect(onSelectTrack).not.toHaveBeenCalled();
    expect(onOpenTrack).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Enable EQ" }));
    expect(onSelectTrack).not.toHaveBeenCalled();
  });
});
