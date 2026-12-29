// @vitest-environment jsdom
import "../../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { MidiClip } from "@composer/song";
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
    snapMode: "1/16" as const,
    quantizeFeel: { strength: 1, swing: 0 },
    onQuantizeFeelChange: vi.fn(),
    onQuantizeSelectedNotes: vi.fn(),
    chordTools: {
      edits: {
        arpeggiate: { type: "arpeggiate", direction: "up", speed: "1/16", octaves: 1 },
        strum: { type: "strum", direction: "up", amount: 0.3 },
      } as const,
      start: vi.fn(),
      adjust: vi.fn(),
    },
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
  it("asks to be collapsed", async () => {
    const user = userEvent.setup();
    const { onCollapsedChange } = renderHeader();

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

  it("quantizes to the snap grid with adjustable strength and swing", async () => {
    const user = userEvent.setup();
    const { onQuantizeSelectedNotes, onQuantizeFeelChange } = renderHeader({
      selectedClip,
      editableSelectedCount: 2,
    });

    await user.click(
      screen.getByRole("button", { name: "Quantize 2 selected notes to 1/16" }),
    );
    expect(onQuantizeSelectedNotes).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Quantize strength and swing" }));
    fireEvent.change(screen.getByRole("slider", { name: "Quantize strength" }), {
      target: { value: "60" },
    });
    expect(onQuantizeFeelChange).toHaveBeenCalledWith({ strength: 0.6, swing: 0 });
    fireEvent.change(screen.getByRole("slider", { name: "Quantize swing" }), {
      target: { value: "50" },
    });
    expect(onQuantizeFeelChange).toHaveBeenCalledWith({ strength: 1, swing: 0.5 });
  });

  it("turns swing off on a triplet grid", async () => {
    const user = userEvent.setup();
    renderHeader({ selectedClip, editableSelectedCount: 1, snapMode: "1/8T" });

    await user.click(screen.getByRole("button", { name: "Quantize strength and swing" }));
    expect(screen.getByRole("slider", { name: "Quantize swing" })).toBeDisabled();
    expect(screen.getByRole("slider", { name: "Quantize strength" })).toBeEnabled();
  });

  it("edits chords when Arpeggiate opens, and again with each setting", async () => {
    const user = userEvent.setup();
    const { chordTools } = renderHeader({ selectedClip, editableSelectedCount: 2 });

    await user.click(screen.getByRole("button", { name: "Arpeggiate 2 selected notes" }));
    expect(chordTools.start).toHaveBeenCalledExactlyOnceWith("arpeggiate");

    await user.click(screen.getByRole("combobox", { name: "Arpeggio octaves" }));
    await user.click(await screen.findByRole("option", { name: "2" }));
    expect(chordTools.adjust).toHaveBeenCalledExactlyOnceWith({
      type: "arpeggiate",
      direction: "up",
      speed: "1/16",
      octaves: 2,
    });
  });

  it("changes how far a strum spreads the notes", async () => {
    const user = userEvent.setup();
    const { chordTools } = renderHeader({ selectedClip, editableSelectedCount: 2 });

    await user.click(screen.getByRole("button", { name: "Strum 2 selected notes" }));
    expect(chordTools.start).toHaveBeenCalledExactlyOnceWith("strum");
    fireEvent.change(screen.getByRole("slider", { name: "Strum amount" }), {
      target: { value: "60" },
    });
    expect(chordTools.adjust).toHaveBeenCalledWith({ type: "strum", direction: "up", amount: 0.6 });
  });
});
