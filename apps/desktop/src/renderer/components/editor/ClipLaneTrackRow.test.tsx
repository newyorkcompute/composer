// @vitest-environment jsdom
import "../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ClipLaneTrackRow } from "./ClipLaneTrackRow";

describe("ClipLaneTrackRow automation overlay", () => {
  it("blocks row pointer and context handlers while automation is active", () => {
    const onRowPointerDown = vi.fn();
    const onRowContextMenuCapture = vi.fn();

    const { rerender } = render(
      <ClipLaneTrackRow
        trackName="Keys"
        trackId="trk-1"
        trackIndex={0}
        isAudible
        isSelected={false}
        isDragging={false}
        trackRowHeight={48}
        automationActive
        onRowPointerDown={onRowPointerDown}
        onRowContextMenuCapture={onRowContextMenuCapture}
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
    expect(onRowContextMenuCapture).not.toHaveBeenCalled();

    rerender(
      <ClipLaneTrackRow
        trackName="Keys"
        trackId="trk-1"
        trackIndex={0}
        isAudible
        isSelected
        isDragging={false}
        trackRowHeight={48}
        automationActive={false}
        onRowPointerDown={onRowPointerDown}
        onRowContextMenuCapture={onRowContextMenuCapture}
      >
        <div data-testid="clip-child">clip</div>
      </ClipLaneTrackRow>,
    );

    fireEvent.pointerDown(row);
    fireEvent.contextMenu(row);
    expect(onRowPointerDown).toHaveBeenCalledTimes(1);
    expect(onRowContextMenuCapture).toHaveBeenCalledTimes(1);
    expect(row.className).not.toContain("has-automation-lane");
    expect(row.className).toContain("is-selected");
    expect(row.getAttribute("tabindex")).toBe("0");
  });

  it("invokes capture context menu when right-clicking a child clip", () => {
    const onRowContextMenuCapture = vi.fn();

    render(
      <ClipLaneTrackRow
        trackName="Keys"
        trackId="trk-1"
        trackIndex={0}
        isAudible
        isSelected={false}
        isDragging={false}
        trackRowHeight={48}
        automationActive={false}
        onRowContextMenuCapture={onRowContextMenuCapture}
      >
        <div data-clip-id="clip-1" data-track-id="trk-1" data-testid="clip-child">
          clip
        </div>
      </ClipLaneTrackRow>,
    );

    fireEvent.contextMenu(screen.getByTestId("clip-child"));
    expect(onRowContextMenuCapture).toHaveBeenCalledTimes(1);
  });
});