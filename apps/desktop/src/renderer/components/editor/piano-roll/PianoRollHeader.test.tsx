// @vitest-environment jsdom
import "../../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { MidiClip } from "@/lib/project";
import { PianoRollHeader } from "./PianoRollHeader";

const selectedClip: MidiClip = {
  id: "clip-1",
  trackId: "track-1",
  name: "Lead melody",
  startBeat: 0,
  durationBeats: 16,
  notes: [
    {
      id: "note-1",
      pitch: 60,
      startBeat: 0,
      durationBeats: 1,
      velocity: 100,
    },
    {
      id: "note-2",
      pitch: 64,
      startBeat: 1,
      durationBeats: 1,
      velocity: 90,
    },
  ],
  locked: false,
};

function renderHeader(
  overrides: Partial<React.ComponentProps<typeof PianoRollHeader>> = {},
) {
  const props = {
    collapsed: false,
    onCollapsedChange: vi.fn(),
    viewTabs: null,
    selectedClip: null,
    isPreviewClip: false,
    isLockedClip: false,
    editableSelectedCount: 0,
    velocityControlValue: 100,
    velocityReadout: 100,
    onVelocityChange: vi.fn(),
    onVelocityCommit: vi.fn(),
    canQuantizeSelectedNotes: true,
    snapLabel: "1/16",
    snapBeats: 0.25,
    onQuantizeSelectedNotes: vi.fn(),
    onDeleteSelectedNotes: vi.fn(),
    horizontalZoomPercent: 100,
    verticalZoomPercent: 125,
    onZoomHorizontal: vi.fn(),
    onResetTimeZoom: vi.fn(),
    onZoomVertical: vi.fn(),
    onResetVerticalZoom: vi.fn(),
    ...overrides,
  };

  return {
    ...props,
    props,
    ...render(<PianoRollHeader {...props} />),
  };
}

describe("PianoRollHeader", () => {
  it("toggles collapse state", async () => {
    const user = userEvent.setup();
    const { onCollapsedChange } = renderHeader({ collapsed: false });

    await user.click(
      screen.getByRole("button", { name: "Collapse piano roll" }),
    );

    expect(onCollapsedChange).toHaveBeenCalledWith(true);
  });

  it("shows placeholder text when no clip is selected", () => {
    renderHeader();

    expect(screen.getByText("No MIDI clip selected")).toBeInTheDocument();
    expect(screen.queryByText(/notes/)).not.toBeInTheDocument();
  });

  it("shows clip metadata when a clip is selected", () => {
    renderHeader({ selectedClip });

    expect(screen.getByText("Lead melody")).toBeInTheDocument();
    expect(screen.getByText("2 notes")).toBeInTheDocument();
  });

  it("shows velocity and delete controls when notes are selected", async () => {
    const user = userEvent.setup();
    const { onDeleteSelectedNotes, onVelocityChange } = renderHeader({
      selectedClip,
      editableSelectedCount: 2,
      velocityControlValue: 88,
      velocityReadout: 88,
    });

    const velocitySlider = screen.getByRole("slider", {
      name: "Velocity for 2 selected notes",
    });
    expect(velocitySlider).toHaveValue("88");

    fireEvent.change(velocitySlider, { target: { value: "95" } });
    expect(onVelocityChange).toHaveBeenCalledWith(95);

    await user.click(
      screen.getByRole("button", { name: "Delete 2 selected notes" }),
    );
    expect(onDeleteSelectedNotes).toHaveBeenCalledTimes(1);
  });

  it("commits a velocity change once, when the key comes up", async () => {
    const user = userEvent.setup();
    const props = {
      selectedClip,
      editableSelectedCount: 1,
      onVelocityCommit: vi.fn(),
    };
    const onVelocityChange = vi.fn((velocityControlValue: number) =>
      view.rerender(
        <PianoRollHeader
          {...view.props}
          velocityControlValue={velocityControlValue}
        />,
      ),
    );
    const view = renderHeader({ ...props, onVelocityChange });

    screen.getByRole("slider", { name: "Velocity for 1 selected note" }).focus();
    await user.keyboard("{ArrowRight>3/}");

    expect(onVelocityChange).toHaveBeenLastCalledWith(103);
    expect(props.onVelocityCommit).toHaveBeenCalledTimes(1);
  });

  it("hides editing controls when collapsed", () => {
    renderHeader({
      selectedClip,
      collapsed: true,
      editableSelectedCount: 2,
    });

    expect(
      screen.queryByRole("slider", { name: /Velocity for/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("125%")).not.toBeInTheDocument();
  });
});
