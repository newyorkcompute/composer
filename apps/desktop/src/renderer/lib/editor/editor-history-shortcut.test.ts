import { describe, expect, it } from "vitest";
import {
  isEditorTextEntryTarget,
  resolveArrangementClipAction,
  resolveEditorHistoryAction,
  resolveEditorMenuHistoryTarget,
  resolvePianoRollClipboardAction,
  shouldHandleArrangementClipKey,
  shouldHandleEditorHistoryKey,
  shouldHandleNoteDeleteKey,
  shouldHandlePianoRollClipboardKey,
  shouldHandlePianoRollNoteDeleteKey,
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

describe("resolvePianoRollClipboardAction", () => {
  it("maps copy and paste shortcuts", () => {
    expect(
      resolvePianoRollClipboardAction({
        key: "c",
        metaKey: true,
        ctrlKey: false,
      }),
    ).toBe("copy");
    expect(
      resolvePianoRollClipboardAction({
        key: "V",
        metaKey: false,
        ctrlKey: true,
      }),
    ).toBe("paste");
  });
});

describe("shouldHandlePianoRollClipboardKey", () => {
  it("handles copy when notes are selected", () => {
    expect(
      shouldHandlePianoRollClipboardKey({
        key: "c",
        metaKey: true,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        repeat: false,
        target: node("DIV"),
        activeEditingSurface: "piano-roll",
        hasEditableClip: true,
        isPreviewClip: false,
        isLockedClip: false,
        hasNoteSelection: true,
        hasClipboard: false,
        hasGridPointer: false,
      }),
    ).toBe("copy");
  });

  it("handles paste at the latest grid pointer", () => {
    expect(
      shouldHandlePianoRollClipboardKey({
        key: "v",
        metaKey: true,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        repeat: false,
        target: node("DIV"),
        activeEditingSurface: "piano-roll",
        hasEditableClip: true,
        isPreviewClip: false,
        isLockedClip: false,
        hasNoteSelection: false,
        hasClipboard: true,
        hasGridPointer: true,
      }),
    ).toBe("paste");
  });

  it("ignores preview clips, locked clips, inactive surfaces, text entry, and missing paste prerequisites", () => {
    expect(
      shouldHandlePianoRollClipboardKey({
        key: "v",
        metaKey: true,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        repeat: false,
        target: node("DIV"),
        activeEditingSurface: "piano-roll",
        hasEditableClip: true,
        isPreviewClip: true,
        isLockedClip: false,
        hasNoteSelection: true,
        hasClipboard: true,
        hasGridPointer: true,
      }),
    ).toBeNull();
    expect(
      shouldHandlePianoRollClipboardKey({
        key: "c",
        metaKey: true,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        repeat: false,
        target: node("DIV"),
        activeEditingSurface: "piano-roll",
        hasEditableClip: true,
        isPreviewClip: false,
        isLockedClip: true,
        hasNoteSelection: true,
        hasClipboard: false,
        hasGridPointer: false,
      }),
    ).toBeNull();
    expect(
      shouldHandlePianoRollClipboardKey({
        key: "c",
        metaKey: true,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        repeat: false,
        target: node("DIV"),
        activeEditingSurface: "arrangement",
        hasEditableClip: true,
        isPreviewClip: false,
        isLockedClip: false,
        hasNoteSelection: true,
        hasClipboard: false,
        hasGridPointer: false,
      }),
    ).toBeNull();
    expect(
      shouldHandlePianoRollClipboardKey({
        key: "c",
        metaKey: true,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        repeat: false,
        target: node("TEXTAREA"),
        activeEditingSurface: "piano-roll",
        hasEditableClip: true,
        isPreviewClip: false,
        isLockedClip: false,
        hasNoteSelection: true,
        hasClipboard: false,
        hasGridPointer: false,
      }),
    ).toBeNull();
    expect(
      shouldHandlePianoRollClipboardKey({
        key: "v",
        metaKey: true,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        repeat: false,
        target: node("DIV"),
        activeEditingSurface: "piano-roll",
        hasEditableClip: true,
        isPreviewClip: false,
        isLockedClip: false,
        hasNoteSelection: false,
        hasClipboard: true,
        hasGridPointer: false,
      }),
    ).toBeNull();
  });
});

describe("shouldHandlePianoRollNoteDeleteKey", () => {
  it("handles delete only on the active piano-roll surface", () => {
    expect(
      shouldHandlePianoRollNoteDeleteKey({
        key: "Delete",
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        repeat: false,
        target: node("DIV"),
        activeEditingSurface: "piano-roll",
        isPreviewClip: false,
        isLockedClip: false,
        hasNoteSelection: true,
      }),
    ).toBe(true);
    expect(
      shouldHandlePianoRollNoteDeleteKey({
        key: "Delete",
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        repeat: false,
        target: node("DIV"),
        activeEditingSurface: "arrangement",
        isPreviewClip: false,
        isLockedClip: false,
        hasNoteSelection: true,
      }),
    ).toBe(false);
  });

  it("ignores locked and preview clips", () => {
    expect(
      shouldHandlePianoRollNoteDeleteKey({
        key: "Delete",
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        repeat: false,
        target: node("DIV"),
        activeEditingSurface: "piano-roll",
        isPreviewClip: false,
        isLockedClip: true,
        hasNoteSelection: true,
      }),
    ).toBe(false);
    expect(
      shouldHandlePianoRollNoteDeleteKey({
        key: "Delete",
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        repeat: false,
        target: node("DIV"),
        activeEditingSurface: "piano-roll",
        isPreviewClip: true,
        isLockedClip: false,
        hasNoteSelection: true,
      }),
    ).toBe(false);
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
        hasCopySelection: true,
        hasClipboard: false,
        canDuplicate: true,
        canDelete: true,
        canSplit: true,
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
        hasCopySelection: false,
        hasClipboard: true,
        canDuplicate: false,
        canDelete: false,
        canSplit: false,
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
        hasCopySelection: true,
        hasClipboard: true,
        canDuplicate: true,
        canDelete: true,
        canSplit: true,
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
        hasCopySelection: true,
        hasClipboard: false,
        canDuplicate: true,
        canDelete: true,
        canSplit: true,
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
        hasCopySelection: true,
        hasClipboard: false,
        canDuplicate: true,
        canDelete: true,
        canSplit: true,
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
        hasCopySelection: true,
        hasClipboard: true,
        canDuplicate: true,
        canDelete: false,
        canSplit: true,
      }),
    ).toBeNull();
  });
});
