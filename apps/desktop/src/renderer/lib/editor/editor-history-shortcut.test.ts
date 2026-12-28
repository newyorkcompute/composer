import { describe, expect, it } from "vitest";
import {
  hasOwnTextUndo,
  isEditorTextEntryTarget,
  resolveArrangementClipAction,
  resolveEditorMenuHistoryTarget,
  shouldHandleArrangementClipKey,
  type EditorKeyboardDomNode,
} from "./editor-history-shortcut";

function node(
  tagName: string,
  options: {
    isContentEditable?: boolean;
    parent?: EditorKeyboardDomNode | null;
  } = {},
): EditorKeyboardDomNode {
  return {
    tagName,
    isContentEditable: options.isContentEditable ?? false,
    parent: options.parent ?? null,
  };
}

describe("resolveEditorMenuHistoryTarget", () => {
  it("routes to app history when available outside text entry", () => {
    expect(
      resolveEditorMenuHistoryTarget({
        action: "undo",
        textEntryFocused: false,
        canUndo: true,
        canRedo: false,
      }),
    ).toBe("app");
    expect(
      resolveEditorMenuHistoryTarget({
        action: "redo",
        textEntryFocused: false,
        canUndo: false,
        canRedo: true,
      }),
    ).toBe("app");
  });

  it("routes to text undo when a text entry target is focused", () => {
    expect(
      resolveEditorMenuHistoryTarget({
        action: "undo",
        textEntryFocused: true,
        canUndo: true,
        canRedo: true,
      }),
    ).toBe("text");
  });

  it("no-ops when app history is unavailable outside text entry", () => {
    expect(
      resolveEditorMenuHistoryTarget({
        action: "undo",
        textEntryFocused: false,
        canUndo: false,
        canRedo: true,
      }),
    ).toBeNull();
    expect(
      resolveEditorMenuHistoryTarget({
        action: "redo",
        textEntryFocused: false,
        canUndo: true,
        canRedo: false,
      }),
    ).toBeNull();
  });
});

describe("hasOwnTextUndo", () => {
  it.each([
    ["text", true],
    ["number", true],
    ["range", false],
    ["checkbox", false],
  ])("for an input of type %s is %s", (inputType, expected) => {
    expect(hasOwnTextUndo({ ...node("INPUT"), inputType })).toBe(expected);
  });
});

describe("domElementToEditorKeyboardNode", () => {
  it("detects contenteditable targets", () => {
    expect(
      isEditorTextEntryTarget(
        node("DIV", { isContentEditable: true }),
      ),
    ).toBe(true);
  });
});

describe("resolveArrangementClipAction", () => {
  it("maps arrangement clip shortcuts", () => {
    expect(
      resolveArrangementClipAction({
        key: "c",
        metaKey: true,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
      }),
    ).toBe("copy");
    expect(
      resolveArrangementClipAction({
        key: "V",
        metaKey: false,
        ctrlKey: true,
        shiftKey: false,
        altKey: false,
      }),
    ).toBe("paste");
    expect(
      resolveArrangementClipAction({
        key: "d",
        metaKey: true,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
      }),
    ).toBe("duplicate");
    expect(
      resolveArrangementClipAction({
        key: "e",
        metaKey: true,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
      }),
    ).toBe("split");
    expect(
      resolveArrangementClipAction({
        key: "Delete",
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
      }),
    ).toBe("delete");
    expect(
      resolveArrangementClipAction({
        key: "Backspace",
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
      }),
    ).toBe("delete");
  });
});

describe("shouldHandleArrangementClipKey", () => {
  it("handles copy and paste when prerequisites are met", () => {
    expect(
      shouldHandleArrangementClipKey({
        key: "c",
        metaKey: true,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        repeat: false,
        target: node("DIV"),
        activeEditingSurface: "arrangement",
        hasTextSelection: false,
        hasCopySelection: true,
        hasClipboard: false,
        canDuplicate: true,
        hasEditableSelection: true,
        canSplit: true,
        canJoin: true,
      }),
    ).toBe("copy");
    expect(
      shouldHandleArrangementClipKey({
        key: "v",
        metaKey: true,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        repeat: false,
        target: node("DIV"),
        activeEditingSurface: "arrangement",
        hasTextSelection: false,
        hasCopySelection: false,
        hasClipboard: true,
        canDuplicate: false,
        hasEditableSelection: false,
        canSplit: false,
        canJoin: false,
      }),
    ).toBe("paste");
  });

  it("ignores inactive surfaces, text entry, repeats, and unavailable actions", () => {
    expect(
      shouldHandleArrangementClipKey({
        key: "c",
        metaKey: true,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        repeat: false,
        target: node("DIV"),
        activeEditingSurface: "piano-roll",
        hasTextSelection: false,
        hasCopySelection: true,
        hasClipboard: true,
        canDuplicate: true,
        hasEditableSelection: true,
        canSplit: true,
        canJoin: true,
      }),
    ).toBeNull();
    expect(
      shouldHandleArrangementClipKey({
        key: "d",
        metaKey: true,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        repeat: true,
        target: node("DIV"),
        activeEditingSurface: "arrangement",
        hasTextSelection: false,
        hasCopySelection: true,
        hasClipboard: false,
        canDuplicate: true,
        hasEditableSelection: true,
        canSplit: true,
        canJoin: true,
      }),
    ).toBeNull();
    expect(
      shouldHandleArrangementClipKey({
        key: "e",
        metaKey: true,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        repeat: false,
        target: node("INPUT"),
        activeEditingSurface: "arrangement",
        hasTextSelection: false,
        hasCopySelection: true,
        hasClipboard: false,
        canDuplicate: true,
        hasEditableSelection: true,
        canSplit: true,
        canJoin: true,
      }),
    ).toBeNull();
    expect(
      shouldHandleArrangementClipKey({
        key: "Delete",
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        repeat: false,
        target: node("DIV"),
        activeEditingSurface: "arrangement",
        hasTextSelection: false,
        hasCopySelection: true,
        hasClipboard: true,
        canDuplicate: true,
        hasEditableSelection: false,
        canSplit: true,
        canJoin: true,
      }),
    ).toBeNull();
  });

  const press = (key: string, changes: Partial<Parameters<typeof shouldHandleArrangementClipKey>[0]> = {}) =>
    shouldHandleArrangementClipKey({
      key,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      repeat: false,
      target: node("DIV"),
      activeEditingSurface: "arrangement",
      hasTextSelection: false,
      hasCopySelection: true,
      hasClipboard: false,
      canDuplicate: true,
      hasEditableSelection: true,
      canSplit: true,
      canJoin: true,
      ...changes,
    });

  it("joins clips when a track has several selected", () => {
    expect(press("j", { metaKey: true })).toBe("join");
    expect(press("j", { metaKey: true, canJoin: false })).toBeNull();
  });

  it("nudges by the grid or by a bar, also while the key is held", () => {
    expect(press("ArrowLeft")).toBe("nudge-earlier");
    expect(press("ArrowRight", { repeat: true })).toBe("nudge-later");
    expect(press("ArrowRight", { shiftKey: true })).toBe("nudge-bar-later");
    expect(press("ArrowRight", { hasEditableSelection: false })).toBeNull();
  });

  it("copies the selected text instead of clips", () => {
    expect(press("x", { metaKey: true })).toBe("cut");
    expect(press("x", { metaKey: true, hasTextSelection: true })).toBeNull();
    expect(press("c", { metaKey: true, hasTextSelection: true })).toBeNull();
  });
});
