import { describe, expect, it } from "vitest";
import { type EditorKeyboardDomNode } from "./editor-history-shortcut";
import { shouldHandleSectionDeleteKey } from "./section-keyboard-shortcut";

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

function sectionDeleteInput(
  overrides: Partial<Parameters<typeof shouldHandleSectionDeleteKey>[0]> = {},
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

describe("shouldHandleSectionDeleteKey", () => {
  it("handles Delete and Backspace on arrangement with a selected section", () => {
    expect(shouldHandleSectionDeleteKey(sectionDeleteInput({ key: "Delete" }))).toBe(
      true,
    );
    expect(
      shouldHandleSectionDeleteKey(sectionDeleteInput({ key: "Backspace" })),
    ).toBe(true);
  });

  it("ignores other keys", () => {
    expect(shouldHandleSectionDeleteKey(sectionDeleteInput({ key: "Enter" }))).toBe(
      false,
    );
  });

  it("ignores key repeats and modifiers", () => {
    expect(shouldHandleSectionDeleteKey(sectionDeleteInput({ repeat: true }))).toBe(
      false,
    );
    expect(shouldHandleSectionDeleteKey(sectionDeleteInput({ metaKey: true }))).toBe(
      false,
    );
    expect(shouldHandleSectionDeleteKey(sectionDeleteInput({ ctrlKey: true }))).toBe(
      false,
    );
    expect(shouldHandleSectionDeleteKey(sectionDeleteInput({ altKey: true }))).toBe(
      false,
    );
    expect(shouldHandleSectionDeleteKey(sectionDeleteInput({ shiftKey: true }))).toBe(
      false,
    );
  });

  it("ignores non-arrangement surfaces", () => {
    expect(
      shouldHandleSectionDeleteKey(
        sectionDeleteInput({ activeEditingSurface: "piano-roll" }),
      ),
    ).toBe(false);
  });

  it("ignores text entry targets and rename mode", () => {
    expect(
      shouldHandleSectionDeleteKey(
        sectionDeleteInput({ target: node("INPUT") }),
      ),
    ).toBe(false);
    expect(
      shouldHandleSectionDeleteKey(sectionDeleteInput({ isRenaming: true })),
    ).toBe(false);
  });

  it("ignores when no section is selected", () => {
    expect(
      shouldHandleSectionDeleteKey(
        sectionDeleteInput({ hasSelectedSection: false }),
      ),
    ).toBe(false);
  });

  it("defers to track, clip, and note delete ownership", () => {
    expect(
      shouldHandleSectionDeleteKey(
        sectionDeleteInput({ hasTrackSelection: true }),
      ),
    ).toBe(false);
    expect(
      shouldHandleSectionDeleteKey(
        sectionDeleteInput({ hasClipSelection: true }),
      ),
    ).toBe(false);
    expect(
      shouldHandleSectionDeleteKey(
        sectionDeleteInput({ hasNoteSelection: true }),
      ),
    ).toBe(false);
  });
});
