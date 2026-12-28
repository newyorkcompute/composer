import type { EditorEditingSurface } from "./active-editing-surface";
import {
  isEditorTextEntryTarget,
  type EditorKeyboardDomNode,
} from "./editor-history-shortcut";

/** What a key does to the selected section. */
export function sectionKeyAction(input: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat: boolean;
  target: EditorKeyboardDomNode | null;
  activeEditingSurface: EditorEditingSurface;
  hasSelectedSection: boolean;
  hasTrackSelection: boolean;
  hasClipSelection: boolean;
  hasNoteSelection: boolean;
  isRenaming: boolean;
}): "delete" | "duplicate" | null {
  if (input.repeat || input.altKey || input.shiftKey) return null;
  if (input.activeEditingSurface !== "arrangement") return null;
  if (isEditorTextEntryTarget(input.target)) return null;
  if (input.isRenaming) return null;
  if (!input.hasSelectedSection) return null;
  if (input.hasTrackSelection || input.hasClipSelection || input.hasNoteSelection) {
    return null;
  }
  if (input.metaKey || input.ctrlKey) {
    return input.key.toLowerCase() === "d" ? "duplicate" : null;
  }
  return input.key === "Delete" || input.key === "Backspace" ? "delete" : null;
}
