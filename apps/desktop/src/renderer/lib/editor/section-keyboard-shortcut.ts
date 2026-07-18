import type { EditorEditingSurface } from "./active-editing-surface";
import {
  isEditorTextEntryTarget,
  type EditorKeyboardDomNode,
} from "./editor-history-shortcut";

export function shouldHandleSectionDeleteKey(input: {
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
}): boolean {
  if (input.repeat) return false;
  if (input.metaKey || input.ctrlKey || input.altKey || input.shiftKey) {
    return false;
  }
  if (input.activeEditingSurface !== "arrangement") return false;
  if (isEditorTextEntryTarget(input.target)) return false;
  if (input.isRenaming) return false;
  if (!input.hasSelectedSection) return false;
  if (input.hasTrackSelection || input.hasClipSelection || input.hasNoteSelection) {
    return false;
  }
  return input.key === "Delete" || input.key === "Backspace";
}
