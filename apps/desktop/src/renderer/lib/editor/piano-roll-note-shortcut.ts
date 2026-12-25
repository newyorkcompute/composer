import type { EditorEditingSurface } from "./active-editing-surface";
import { isEditorTextEntryTarget, type EditorKeyboardDomNode } from "./editor-history-shortcut";

const SEMITONES_PER_OCTAVE = 12;

export type PianoRollNoteShortcut =
  | { type: "select-all" | "cut" | "copy" | "paste" | "duplicate" | "delete" }
  | { type: "nudge"; gridSteps: number; semitones: number };

type KeyPress = {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  repeat: boolean;
};

function shortcutForKey({
  key,
  metaKey,
  ctrlKey,
  shiftKey,
  altKey,
}: KeyPress): PianoRollNoteShortcut | null {
  if (altKey) return null;
  if (metaKey || ctrlKey) {
    if (shiftKey) return null;
    switch (key.toLowerCase()) {
      case "a":
        return { type: "select-all" };
      case "x":
        return { type: "cut" };
      case "c":
        return { type: "copy" };
      case "v":
        return { type: "paste" };
      case "d":
        return { type: "duplicate" };
      default:
        return null;
    }
  }
  const semitones = shiftKey ? SEMITONES_PER_OCTAVE : 1;
  switch (key) {
    case "Delete":
    case "Backspace":
      return { type: "delete" };
    case "ArrowUp":
      return { type: "nudge", gridSteps: 0, semitones };
    case "ArrowDown":
      return { type: "nudge", gridSteps: 0, semitones: -semitones };
    case "ArrowLeft":
      return shiftKey ? null : { type: "nudge", gridSteps: -1, semitones: 0 };
    case "ArrowRight":
      return shiftKey ? null : { type: "nudge", gridSteps: 1, semitones: 0 };
    default:
      return null;
  }
}

/** What a key press does to the notes in the piano roll, or null to leave the key alone. */
export function resolvePianoRollNoteShortcut(
  input: KeyPress & {
    target: EditorKeyboardDomNode | null;
    activeEditingSurface: EditorEditingSurface;
    canSelectNotes: boolean;
    canEditNotes: boolean;
    hasNoteSelection: boolean;
    canPaste: boolean;
  },
): PianoRollNoteShortcut | null {
  if (input.activeEditingSurface !== "piano-roll") return null;
  if (isEditorTextEntryTarget(input.target)) return null;

  const shortcut = shortcutForKey(input);
  if (!shortcut) return null;
  if (input.repeat && shortcut.type !== "nudge") return null;

  switch (shortcut.type) {
    case "select-all":
      return input.canSelectNotes ? shortcut : null;
    case "paste":
      return input.canEditNotes && input.canPaste ? shortcut : null;
    default:
      return input.canEditNotes && input.hasNoteSelection ? shortcut : null;
  }
}
