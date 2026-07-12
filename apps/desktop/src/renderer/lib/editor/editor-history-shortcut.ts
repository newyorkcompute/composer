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
