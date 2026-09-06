// @vitest-environment jsdom
import "../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ClipLaneTrackRow } from "./ClipLaneTrackRow";

describe("ClipLaneTrackRow automation overlay", () => {
  it("blocks row pointer and context handlers while automation is active", () => {
    const onRowPointerDown = vi.fn();
    const onRowContextMenu = vi.fn();

    const { rerender } = render(
      <ClipLaneTrackRow
        trackId="trk-1"
        trackIndex={0}
        isAudible
        trackRowHeight={48}
        automationActive
        onRowPointerDown={onRowPointerDown}
        onRowContextMenu={onRowContextMenu}
      >
        <div data-testid="clip-child">clip</div>
      </ClipLaneTrackRow>,
    );

    const row = screen.getByTestId("clip-lane-track-row");
    expect(row.className).toContain("has-automation-lane");
    expect(row.getAttribute("tabindex")).toBe("-1");
    fireEvent.pointerDown(row);
    fireEvent.contextMenu(row);
    expect(onRowPointerDown).not.toHaveBeenCalled();
    expect(onRowContextMenu).not.toHaveBeenCalled();

    rerender(
      <ClipLaneTrackRow
        trackId="trk-1"
        trackIndex={0}
        isAudible
        trackRowHeight={48}
        automationActive={false}
        onRowPointerDown={onRowPointerDown}
        onRowContextMenu={onRowContextMenu}
      >
        <div data-testid="clip-child">clip</div>
      </ClipLaneTrackRow>,
    );

    fireEvent.pointerDown(row);
    fireEvent.contextMenu(row);
    expect(onRowPointerDown).toHaveBeenCalledTimes(1);
    expect(onRowContextMenu).toHaveBeenCalledTimes(1);
    expect(row.className).not.toContain("has-automation-lane");
    expect(row.getAttribute("tabindex")).toBe("0");
  });
});
