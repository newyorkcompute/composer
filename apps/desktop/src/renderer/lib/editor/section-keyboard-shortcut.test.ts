import { describe, expect, it } from "vitest";
import { type EditorKeyboardDomNode } from "./editor-history-shortcut";
import { sectionKeyAction } from "./section-keyboard-shortcut";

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

function sectionKeyInput(
  overrides: Partial<Parameters<typeof sectionKeyAction>[0]> = {},
) {
  return {
    key: "Delete",
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    target: node("DIV"),
    activeEditingSurface: "arrangement" as const,
    hasSelectedSection: true,
    hasTrackSelection: false,
    hasClipSelection: false,
    hasNoteSelection: false,
    isRenaming: false,
    ...overrides,
  };
}

describe("sectionKeyAction", () => {
  it("handles Delete and Backspace on arrangement with a selected section", () => {
    expect(sectionKeyAction(sectionKeyInput({ key: "Delete" }))).toBe("delete");
    expect(
      sectionKeyAction(sectionKeyInput({ key: "Backspace" })),
    ).toBe("delete");
  });

  it("duplicates on Command+D, or Control+D", () => {
    expect(sectionKeyAction(sectionKeyInput({ key: "d", metaKey: true }))).toBe("duplicate");
    expect(sectionKeyAction(sectionKeyInput({ key: "d", ctrlKey: true }))).toBe("duplicate");
    expect(sectionKeyAction(sectionKeyInput({ key: "d" }))).toBeNull();
  });

  it("ignores other keys", () => {
    expect(sectionKeyAction(sectionKeyInput({ key: "Enter" }))).toBeNull();
  });

  it("ignores key repeats and modifiers", () => {
    expect(sectionKeyAction(sectionKeyInput({ repeat: true }))).toBeNull();
    expect(sectionKeyAction(sectionKeyInput({ metaKey: true }))).toBeNull();
    expect(sectionKeyAction(sectionKeyInput({ ctrlKey: true }))).toBeNull();
    expect(sectionKeyAction(sectionKeyInput({ altKey: true }))).toBeNull();
    expect(sectionKeyAction(sectionKeyInput({ shiftKey: true }))).toBeNull();
  });

  it("ignores non-arrangement surfaces", () => {
    expect(
      sectionKeyAction(
        sectionKeyInput({ activeEditingSurface: "piano-roll" }),
      ),
    ).toBeNull();
  });

  it("ignores text entry targets and rename mode", () => {
    expect(
      sectionKeyAction(
        sectionKeyInput({ target: node("INPUT") }),
      ),
    ).toBeNull();
    expect(
      sectionKeyAction(sectionKeyInput({ isRenaming: true })),
    ).toBeNull();
  });

  it("ignores when no section is selected", () => {
    expect(
      sectionKeyAction(
        sectionKeyInput({ hasSelectedSection: false }),
      ),
    ).toBeNull();
  });

  it("defers to track, clip, and note delete ownership", () => {
    expect(
      sectionKeyAction(
        sectionKeyInput({ hasTrackSelection: true }),
      ),
    ).toBeNull();
    expect(
      sectionKeyAction(
        sectionKeyInput({ hasClipSelection: true }),
      ),
    ).toBeNull();
    expect(
      sectionKeyAction(
        sectionKeyInput({ hasNoteSelection: true }),
      ),
    ).toBeNull();
  });
});
