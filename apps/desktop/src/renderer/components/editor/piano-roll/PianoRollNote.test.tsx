// @vitest-environment jsdom
import "../../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { MidiNote } from "@composer/song";
import { PianoRollNote } from "./PianoRollNote";

const testNote: MidiNote = {
  id: "note-1",
  pitch: 60,
  startBeat: 4,
  durationBeats: 1,
  velocity: 100,
};

function renderNote(
  overrides: Partial<React.ComponentProps<typeof PianoRollNote>> = {},
) {
  const props = {
    note: testNote,
    clipStartBeat: 0,
    pixelsPerBeat: 24,
    rowHeight: 13,
    noteHeight: 11,
    isSelected: false,
    isDragging: false,
    isNotesEditable: false,
    isPreviewClip: false,
    isLockedClip: false,
    isDisabled: false,
    getIsNoteDragActive: () => false,
    onNoteClick: vi.fn(),
    onNotePointerDown: vi.fn(),
    ...overrides,
  };

  return {
    ...props,
    ...render(<PianoRollNote {...props} />),
  };
}

describe("PianoRollNote", () => {
  it("exposes aria-label and selected state", () => {
    renderNote({ isSelected: true });

    const note = screen.getByRole("button", {
      name: "Note C4, beat 4.00, duration 1 beats, velocity 100",
    });

    expect(note).toHaveAttribute("aria-pressed", "true");
    expect(note).toHaveClass("is-selected");
  });

  it("calls onNoteClick when clicked", async () => {
    const user = userEvent.setup();
    const { onNoteClick } = renderNote();

    await user.click(
      screen.getByRole("button", {
        name: "Note C4, beat 4.00, duration 1 beats, velocity 100",
      }),
    );

    expect(onNoteClick).toHaveBeenCalledTimes(1);
    expect(onNoteClick).toHaveBeenCalledWith(testNote);
  });

  it("calls onNotePointerDown when editable and not preview", () => {
    const { onNotePointerDown } = renderNote({
      isNotesEditable: true,
      isPreviewClip: false,
    });
    const note = screen.getByRole("button", {
      name: "Note C4, beat 4.00, duration 1 beats, velocity 100",
    });

    fireEvent.pointerDown(note, { pointerId: 1, clientX: 12, button: 0 });

    expect(onNotePointerDown).toHaveBeenCalledTimes(1);
    expect(vi.mocked(onNotePointerDown).mock.calls[0]?.[1]).toBe("note-1");
  });

  it("does not wire pointer down for preview clips", () => {
    const { onNotePointerDown } = renderNote({
      isNotesEditable: true,
      isPreviewClip: true,
    });
    const note = screen.getByRole("button", {
      name: "Note C4, beat 4.00, duration 1 beats, velocity 100",
    });

    fireEvent.pointerDown(note, { pointerId: 1, clientX: 12, button: 0 });

    expect(onNotePointerDown).not.toHaveBeenCalled();
  });

  it("shows resize grips when selected and editable", () => {
    renderNote({ isSelected: true, isNotesEditable: true });

    expect(document.querySelectorAll(".editor-note-grip")).toHaveLength(2);
  });
});
