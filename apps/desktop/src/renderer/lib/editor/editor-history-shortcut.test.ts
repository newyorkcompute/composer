import { describe, expect, it } from "vitest";
import {
  isEditorTextEntryTarget,
  resolveEditorHistoryAction,
  shouldHandleEditorHistoryKey,
  shouldHandleNoteDeleteKey,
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

describe("resolveEditorHistoryAction", () => {
  it("maps undo and redo shortcuts", () => {
    expect(
      resolveEditorHistoryAction({
        key: "z",
        shiftKey: false,
        metaKey: true,
        ctrlKey: false,
      }),
    ).toBe("undo");
    expect(
      resolveEditorHistoryAction({
        key: "z",
        shiftKey: true,
        metaKey: true,
        ctrlKey: false,
      }),
    ).toBe("redo");
    expect(
      resolveEditorHistoryAction({
        key: "y",
        shiftKey: false,
        metaKey: false,
        ctrlKey: true,
      }),
    ).toBe("redo");
  });
});

describe("shouldHandleEditorHistoryKey", () => {
  it("handles undo when available", () => {
    expect(
      shouldHandleEditorHistoryKey({
        key: "z",
        shiftKey: false,
        metaKey: true,
        ctrlKey: false,
        repeat: false,
        target: node("DIV"),
        canUndo: true,
        canRedo: false,
      }),
    ).toBe("undo");
  });

  it("ignores undo when unavailable or repeated", () => {
    expect(
      shouldHandleEditorHistoryKey({
        key: "z",
        shiftKey: false,
        metaKey: true,
        ctrlKey: false,
        repeat: true,
        target: node("DIV"),
        canUndo: true,
        canRedo: false,
      }),
    ).toBeNull();
    expect(
      shouldHandleEditorHistoryKey({
        key: "z",
        shiftKey: false,
        metaKey: true,
        ctrlKey: false,
        repeat: false,
        target: node("DIV"),
        canUndo: false,
        canRedo: true,
      }),
    ).toBeNull();
  });

  it("ignores text entry targets", () => {
    expect(
      shouldHandleEditorHistoryKey({
        key: "z",
        shiftKey: false,
        metaKey: true,
        ctrlKey: false,
        repeat: false,
        target: node("TEXTAREA"),
        canUndo: true,
        canRedo: false,
      }),
    ).toBeNull();
  });
});

describe("shouldHandleNoteDeleteKey", () => {
  it("handles delete and backspace outside text entry", () => {
    expect(
      shouldHandleNoteDeleteKey({
        key: "Delete",
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        repeat: false,
        target: node("BUTTON"),
      }),
    ).toBe(true);
    expect(
      shouldHandleNoteDeleteKey({
        key: "Backspace",
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        repeat: false,
        target: node("DIV"),
      }),
    ).toBe(true);
  });

  it("ignores modifier shortcuts and text entry", () => {
    expect(
      shouldHandleNoteDeleteKey({
        key: "Delete",
        metaKey: true,
        ctrlKey: false,
        altKey: false,
        repeat: false,
        target: node("DIV"),
      }),
    ).toBe(false);
    expect(
      shouldHandleNoteDeleteKey({
        key: "Backspace",
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        repeat: false,
        target: node("INPUT"),
      }),
    ).toBe(false);
  });

  it("ignores repeated delete events", () => {
    expect(
      shouldHandleNoteDeleteKey({
        key: "Delete",
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        repeat: true,
        target: node("DIV"),
      }),
    ).toBe(false);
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
