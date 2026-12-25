import { describe, expect, it } from "vitest";
import { resolvePianoRollNoteShortcut } from "./piano-roll-note-shortcut";

type Input = Parameters<typeof resolvePianoRollNoteShortcut>[0];

const div = { tagName: "DIV", isContentEditable: false, parent: null };

function resolve(overrides: Partial<Input>) {
  return resolvePianoRollNoteShortcut({
    key: "",
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    repeat: false,
    target: div,
    activeEditingSurface: "piano-roll",
    canSelectNotes: true,
    canEditNotes: true,
    hasNoteSelection: true,
    canPaste: true,
    ...overrides,
  });
}

const SHORTCUTS: readonly Partial<Input>[] = [
  { key: "a", metaKey: true },
  { key: "c", metaKey: true },
  { key: "v", metaKey: true },
  { key: "d", metaKey: true },
  { key: "Delete" },
  { key: "ArrowUp" },
];

describe("resolvePianoRollNoteShortcut", () => {
  it.each([
    ["a", "select-all"],
    ["x", "cut"],
    ["c", "copy"],
    ["V", "paste"],
    ["d", "duplicate"],
  ])("maps Cmd or Ctrl with %s to %s", (key, type) => {
    expect(resolve({ key, metaKey: true })).toEqual({ type });
    expect(resolve({ key, ctrlKey: true })).toEqual({ type });
    expect(resolve({ key })).toBeNull();
    expect(resolve({ key, metaKey: true, shiftKey: true })).toBeNull();
  });

  it("maps both delete keys", () => {
    expect(resolve({ key: "Delete" })).toEqual({ type: "delete" });
    expect(resolve({ key: "Backspace" })).toEqual({ type: "delete" });
    expect(resolve({ key: "Delete", metaKey: true })).toBeNull();
  });

  it("maps arrows to grid steps and semitones, and Shift to octaves", () => {
    const nudge = (gridSteps: number, semitones: number) => ({ type: "nudge", gridSteps, semitones });
    expect(resolve({ key: "ArrowLeft" })).toEqual(nudge(-1, 0));
    expect(resolve({ key: "ArrowRight" })).toEqual(nudge(1, 0));
    expect(resolve({ key: "ArrowUp" })).toEqual(nudge(0, 1));
    expect(resolve({ key: "ArrowDown" })).toEqual(nudge(0, -1));
    expect(resolve({ key: "ArrowUp", shiftKey: true })).toEqual(nudge(0, 12));
    expect(resolve({ key: "ArrowDown", shiftKey: true })).toEqual(nudge(0, -12));
    expect(resolve({ key: "ArrowRight", shiftKey: true })).toBeNull();
  });

  it("repeats only nudges while a key is held", () => {
    expect(resolve({ key: "ArrowUp", repeat: true })).not.toBeNull();
    expect(resolve({ key: "d", metaKey: true, repeat: true })).toBeNull();
    expect(resolve({ key: "Delete", repeat: true })).toBeNull();
  });

  it.each(SHORTCUTS)("leaves $key alone in text fields, elsewhere in the app and with Alt", (press) => {
    expect(resolve({ ...press, target: { ...div, tagName: "TEXTAREA" } })).toBeNull();
    expect(resolve({ ...press, activeEditingSurface: "arrangement" })).toBeNull();
    expect(resolve({ ...press, altKey: true })).toBeNull();
  });

  it("only selects in a read-only clip", () => {
    const types = SHORTCUTS.map((press) => resolve({ ...press, canEditNotes: false })?.type);
    expect(types.filter(Boolean)).toEqual(["select-all"]);
    expect(resolve({ key: "a", metaKey: true, canSelectNotes: false })).toBeNull();
  });

  it("needs a selection, except to select and paste", () => {
    const types = SHORTCUTS.map((press) => resolve({ ...press, hasNoteSelection: false })?.type);
    expect(types.filter(Boolean)).toEqual(["select-all", "paste"]);
    expect(resolve({ key: "v", metaKey: true, canPaste: false })).toBeNull();
  });
});
