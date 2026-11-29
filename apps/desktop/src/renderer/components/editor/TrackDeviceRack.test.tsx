// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createMidiTrackFixture } from "./track-list/track-insert-test-fixtures";
import { TrackDeviceRack } from "./TrackDeviceRack";

describe("TrackDeviceRack", () => {
  it("renders horizontal device modules with rotary knobs", () => {
    render(
      <TrackDeviceRack
        track={createMidiTrackFixture()}
        dispatch={vi.fn()}
        collapsed={false}
        onCollapsedChange={vi.fn()}
      />,
    );

    expect(screen.getByRole("region", { name: "Lead devices" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "EQ" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Compressor" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Reverb" })).toBeInTheDocument();
    expect(screen.getByRole("slider", { name: "Lead Low" })).toHaveAttribute(
      "data-slot",
      "rotary-knob",
    );
    expect(screen.getByRole("slider", { name: "Lead Mid" })).toBeInTheDocument();
    expect(screen.getByRole("slider", { name: "Lead High" })).toBeInTheDocument();
  });

  it("can collapse and reveal", async () => {
    const user = userEvent.setup();
    const onCollapsedChange = vi.fn();

    const { rerender } = render(
      <TrackDeviceRack
        track={createMidiTrackFixture()}
        dispatch={vi.fn()}
        collapsed={false}
        onCollapsedChange={onCollapsedChange}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Collapse device rack" }));
    expect(onCollapsedChange).toHaveBeenCalledWith(true);

    rerender(
      <TrackDeviceRack
        track={createMidiTrackFixture()}
        dispatch={vi.fn()}
        collapsed
        onCollapsedChange={onCollapsedChange}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Devices · Lead" }));
    expect(onCollapsedChange).toHaveBeenCalledWith(false);
  });
});
