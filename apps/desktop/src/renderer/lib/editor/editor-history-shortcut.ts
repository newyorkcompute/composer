import type { EditorEditingSurface } from "./active-editing-surface";

export interface EditorKeyboardDomNode {
  tagName: string;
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

export type EditorHistoryAction = "undo" | "redo";

export function resolveEditorHistoryAction(input: {
  key: string;
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
}): EditorHistoryAction | null {
  const mod = input.metaKey || input.ctrlKey;
  if (!mod) return null;

  const key = input.key.toLowerCase();
  if (key === "z" && input.shiftKey) return "redo";
  if (key === "z" && !input.shiftKey) return "undo";
  if (key === "y" && input.ctrlKey && !input.metaKey) return "redo";
  return null;
}

export function shouldHandleEditorHistoryKey(input: {
  key: string;
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  repeat: boolean;
  target: EditorKeyboardDomNode | null;
  canUndo: boolean;
  canRedo: boolean;
}): EditorHistoryAction | null {
  if (input.repeat) return null;
  if (isEditorTextEntryTarget(input.target)) return null;

  const action = resolveEditorHistoryAction(input);
  if (!action) return null;
  if (action === "undo" && !input.canUndo) return null;
  if (action === "redo" && !input.canRedo) return null;
  return action;
}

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

export function shouldHandleNoteDeleteKey(input: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  repeat: boolean;
  target: EditorKeyboardDomNode | null;
}): boolean {
  if (input.repeat) return false;
  if (input.metaKey || input.ctrlKey || input.altKey) return false;
  if (isEditorTextEntryTarget(input.target)) return false;
  return input.key === "Delete" || input.key === "Backspace";
}

export function shouldHandlePianoRollNoteDeleteKey(input: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  repeat: boolean;
  target: EditorKeyboardDomNode | null;
  activeEditingSurface: EditorEditingSurface;
  isPreviewClip: boolean;
  isLockedClip: boolean;
  hasNoteSelection: boolean;
}): boolean {
  if (input.activeEditingSurface !== "piano-roll") return false;
  if (input.isPreviewClip || input.isLockedClip) return false;
  if (!input.hasNoteSelection) return false;
  return shouldHandleNoteDeleteKey(input);
}

export type PianoRollClipboardAction = "copy" | "paste";

export function resolvePianoRollClipboardAction(input: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
}): PianoRollClipboardAction | null {
  const mod = input.metaKey || input.ctrlKey;
  if (!mod) return null;

  const key = input.key.toLowerCase();
  if (key === "c") return "copy";
  if (key === "v") return "paste";
  return null;
}

export function shouldHandlePianoRollClipboardKey(input: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  repeat: boolean;
  target: EditorKeyboardDomNode | null;
  activeEditingSurface: EditorEditingSurface;
  hasEditableClip: boolean;
  isPreviewClip: boolean;
  isLockedClip: boolean;
  hasNoteSelection: boolean;
  hasClipboard: boolean;
  hasGridPointer: boolean;
}): PianoRollClipboardAction | null {
  if (input.repeat) return null;
  if (input.altKey) return null;
  if (input.activeEditingSurface !== "piano-roll") return null;
  if (isEditorTextEntryTarget(input.target)) return null;
  if (!input.hasEditableClip || input.isPreviewClip || input.isLockedClip) return null;

  const action = resolvePianoRollClipboardAction(input);
  if (!action) return null;
  if (action === "copy" && !input.hasNoteSelection) return null;
  if (action === "paste" && (!input.hasClipboard || !input.hasGridPointer)) {
    return null;
  }
  return action;
}

export type ArrangementClipAction =
  | "copy"
  | "paste"
  | "duplicate"
  | "delete"
  | "split";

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
    if (key === "c") return "copy";
    if (key === "v") return "paste";
    if (key === "d") return "duplicate";
    if (key === "e") return "split";
    return null;
  }

  if (!mod && !input.altKey) {
    if (input.key === "Delete" || input.key === "Backspace") return "delete";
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
  hasCopySelection: boolean;
  hasClipboard: boolean;
  canDuplicate: boolean;
  canDelete: boolean;
  canSplit: boolean;
}): ArrangementClipAction | null {
  if (input.repeat) return null;
  if (input.activeEditingSurface !== "arrangement") return null;
  if (isEditorTextEntryTarget(input.target)) return null;

  const action = resolveArrangementClipAction(input);
  if (!action) return null;
  if (action === "copy" && !input.hasCopySelection) return null;
  if (action === "paste" && !input.hasClipboard) return null;
  if (action === "duplicate" && !input.canDuplicate) return null;
  if (action === "delete" && !input.canDelete) return null;
  if (action === "split" && !input.canSplit) return null;
  return action;
}
