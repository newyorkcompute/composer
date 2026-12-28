import type { EditorEditingSurface } from "./active-editing-surface";

export interface EditorKeyboardDomNode {
  tagName: string;
  /** The `type` of an input. */
  inputType?: string;
  isContentEditable: boolean;
  parent: EditorKeyboardDomNode | null;
}

export function domElementToEditorKeyboardNode(
  element: Element | null,
): EditorKeyboardDomNode | null {
  if (!element) return null;
  const htmlElement = element instanceof HTMLElement ? element : null;
  return {
    tagName: element.tagName,
    inputType: element instanceof HTMLInputElement ? element.type : undefined,
    isContentEditable: htmlElement?.isContentEditable ?? false,
    parent: domElementToEditorKeyboardNode(element.parentElement),
  };
}

export function isEditorTextEntryTarget(
  target: EditorKeyboardDomNode | null,
): boolean {
  let current = target;
  while (current) {
    const tag = current.tagName.toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") return true;
    if (current.isContentEditable) return true;
    current = current.parent;
  }
  return false;
}

/** Inputs such as sliders, which have no text of their own to undo. */
const TEXTLESS_INPUT_TYPES = new Set(["range", "checkbox", "radio", "button"]);

/** Whether undo belongs to the text being typed rather than to the song. */
export function hasOwnTextUndo(target: EditorKeyboardDomNode | null): boolean {
  if (target?.inputType && TEXTLESS_INPUT_TYPES.has(target.inputType)) return false;
  return isEditorTextEntryTarget(target);
}

export type EditorHistoryAction = "undo" | "redo";

export type EditorMenuHistoryTarget = "app" | "text" | null;

/**
 * Decide where a native Edit-menu undo/redo action should apply.
 * Uses a tracked text-entry focus flag because opening the menu bar
 * blurs the webContents, so `document.activeElement` is unreliable.
 */
export function resolveEditorMenuHistoryTarget(input: {
  action: EditorHistoryAction;
  textEntryFocused: boolean;
  canUndo: boolean;
  canRedo: boolean;
}): EditorMenuHistoryTarget {
  if (input.textEntryFocused) return "text";
  if (input.action === "undo" && !input.canUndo) return null;
  if (input.action === "redo" && !input.canRedo) return null;
  return "app";
}

export type ArrangementClipAction =
  | "select-all"
  | "cut"
  | "copy"
  | "paste"
  | "duplicate"
  | "delete"
  | "split"
  | "join"
  | "nudge-earlier"
  | "nudge-later"
  | "nudge-bar-earlier"
  | "nudge-bar-later";

export function resolveArrangementClipAction(input: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): ArrangementClipAction | null {
  const mod = input.metaKey || input.ctrlKey;
  const key = input.key.toLowerCase();

  if (mod && !input.shiftKey && !input.altKey) {
    if (key === "a") return "select-all";
    if (key === "x") return "cut";
    if (key === "c") return "copy";
    if (key === "v") return "paste";
    if (key === "d") return "duplicate";
    if (key === "e") return "split";
    if (key === "j") return "join";
    return null;
  }

  if (!mod && !input.altKey) {
    if (input.key === "Delete" || input.key === "Backspace") return "delete";
    if (input.key === "ArrowLeft") {
      return input.shiftKey ? "nudge-bar-earlier" : "nudge-earlier";
    }
    if (input.key === "ArrowRight") {
      return input.shiftKey ? "nudge-bar-later" : "nudge-later";
    }
  }

  return null;
}

export function shouldHandleArrangementClipKey(input: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  repeat: boolean;
  target: EditorKeyboardDomNode | null;
  activeEditingSurface: EditorEditingSurface;
  /** Whether text on the page is selected, which is then what copying is about. */
  hasTextSelection: boolean;
  hasCopySelection: boolean;
  hasClipboard: boolean;
  canDuplicate: boolean;
  hasEditableSelection: boolean;
  canSplit: boolean;
  canJoin: boolean;
}): ArrangementClipAction | null {
  if (input.activeEditingSurface !== "arrangement") return null;
  if (isEditorTextEntryTarget(input.target)) return null;

  const action = resolveArrangementClipAction(input);
  if (!action) return null;

  const canRun: Record<ArrangementClipAction, boolean> = {
    "select-all": true,
    cut: input.hasEditableSelection && !input.hasTextSelection,
    copy: input.hasCopySelection && !input.hasTextSelection,
    paste: input.hasClipboard,
    duplicate: input.canDuplicate,
    delete: input.hasEditableSelection,
    split: input.canSplit,
    join: input.canJoin,
    "nudge-earlier": input.hasEditableSelection,
    "nudge-later": input.hasEditableSelection,
    "nudge-bar-earlier": input.hasEditableSelection,
    "nudge-bar-later": input.hasEditableSelection,
  };
  if (input.repeat && !action.startsWith("nudge")) return null;
  return canRun[action] ? action : null;
}
