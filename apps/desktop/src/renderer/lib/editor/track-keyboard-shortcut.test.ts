import { describe, expect, it } from "vitest";
import { type EditorKeyboardDomNode } from "./editor-history-shortcut";
import {
  resolveArrangementTrackAction,
  resolveExtendedTrackSelection,
  resolveNextTrackIndex,
  shouldHandleArrangementTrackKey,
} from "./track-keyboard-shortcut";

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

function trackKeyInput(
  overrides: Partial<Parameters<typeof shouldHandleArrangementTrackKey>[0]> = {},
) {
  return {
    key: "m",
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    target: node("DIV"),
    activeEditingSurface: "arrangement" as const,
    hasTrackSelection: true,
    hasClipSelection: false,
    hasNoteSelection: false,
    ...overrides,
  };
}

describe("resolveArrangementTrackAction", () => {
  it("maps mute and solo keys case-insensitively", () => {
    expect(resolveArrangementTrackAction({ key: "m" })).toBe("toggle-mute");
    expect(resolveArrangementTrackAction({ key: "M" })).toBe("toggle-mute");
    expect(resolveArrangementTrackAction({ key: "s" })).toBe("toggle-solo");
    expect(resolveArrangementTrackAction({ key: "S" })).toBe("toggle-solo");
  });

  it("maps arrow keys to track selection", () => {
    expect(resolveArrangementTrackAction({ key: "ArrowUp" })).toBe(
      "select-previous",
    );
    expect(resolveArrangementTrackAction({ key: "ArrowDown" })).toBe(
      "select-next",
    );
  });

  it("maps shift+arrow keys to selection extension", () => {
    expect(
      resolveArrangementTrackAction({ key: "ArrowUp", shiftKey: true }),
    ).toBe("extend-previous");
    expect(
      resolveArrangementTrackAction({ key: "ArrowDown", shiftKey: true }),
    ).toBe("extend-next");
  });

  it("maps Escape to clear selection", () => {
    expect(resolveArrangementTrackAction({ key: "Escape" })).toBe(
      "clear-selection",
    );
  });

  it("maps Delete and Backspace to track deletion", () => {
    expect(resolveArrangementTrackAction({ key: "Delete" })).toBe(
      "delete-track",
    );
    expect(resolveArrangementTrackAction({ key: "Backspace" })).toBe(
      "delete-track",
    );
  });

  it("returns null for unrelated keys", () => {
    expect(resolveArrangementTrackAction({ key: "a" })).toBeNull();
    expect(resolveArrangementTrackAction({ key: "Enter" })).toBeNull();
  });
});

describe("shouldHandleArrangementTrackKey", () => {
  it("handles mute and solo in arrangement when unmodified", () => {
    expect(shouldHandleArrangementTrackKey(trackKeyInput({ key: "m" }))).toBe(
      "toggle-mute",
    );
    expect(shouldHandleArrangementTrackKey(trackKeyInput({ key: "M" }))).toBe(
      "toggle-mute",
    );
    expect(shouldHandleArrangementTrackKey(trackKeyInput({ key: "s" }))).toBe(
      "toggle-solo",
    );
    expect(shouldHandleArrangementTrackKey(trackKeyInput({ key: "S" }))).toBe(
      "toggle-solo",
    );
  });

  it("handles arrow navigation in arrangement", () => {
    expect(
      shouldHandleArrangementTrackKey(trackKeyInput({ key: "ArrowUp" })),
    ).toBe("select-previous");
    expect(
      shouldHandleArrangementTrackKey(trackKeyInput({ key: "ArrowDown" })),
    ).toBe("select-next");
  });

  it("handles Escape to clear selection in arrangement", () => {
    expect(
      shouldHandleArrangementTrackKey(trackKeyInput({ key: "Escape" })),
    ).toBe("clear-selection");
  });

  it("handles track deletion when tracks exclusively own the selection", () => {
    expect(
      shouldHandleArrangementTrackKey(trackKeyInput({ key: "Delete" })),
    ).toBe("delete-track");
    expect(
      shouldHandleArrangementTrackKey(trackKeyInput({ key: "Backspace" })),
    ).toBe("delete-track");
  });

  it("does not delete tracks when clips or notes own Delete", () => {
    expect(
      shouldHandleArrangementTrackKey(
        trackKeyInput({ key: "Delete", hasClipSelection: true }),
      ),
    ).toBeNull();
    expect(
      shouldHandleArrangementTrackKey(
        trackKeyInput({ key: "Backspace", hasNoteSelection: true }),
      ),
    ).toBeNull();
    expect(
      shouldHandleArrangementTrackKey(
        trackKeyInput({ key: "Delete", hasTrackSelection: false }),
      ),
    ).toBeNull();
  });

  it("ignores repeated track deletion", () => {
    expect(
      shouldHandleArrangementTrackKey(
        trackKeyInput({ key: "Delete", repeat: true }),
      ),
    ).toBeNull();
  });

  it("ignores track deletion with modifiers or in text entry", () => {
    for (const modifier of [
      "metaKey",
      "ctrlKey",
      "altKey",
      "shiftKey",
    ] as const) {
      expect(
        shouldHandleArrangementTrackKey(
          trackKeyInput({ key: "Delete", [modifier]: true }),
        ),
      ).toBeNull();
    }
    expect(
      shouldHandleArrangementTrackKey(
        trackKeyInput({ key: "Backspace", target: node("INPUT") }),
      ),
    ).toBeNull();
  });

  it("ignores repeated keydowns for mute and solo", () => {
    expect(
      shouldHandleArrangementTrackKey(
        trackKeyInput({ key: "m", repeat: true }),
      ),
    ).toBeNull();
    expect(
      shouldHandleArrangementTrackKey(
        trackKeyInput({ key: "s", repeat: true }),
      ),
    ).toBeNull();
  });

  it("allows repeated keydowns for arrow navigation", () => {
    expect(
      shouldHandleArrangementTrackKey(
        trackKeyInput({ key: "ArrowUp", repeat: true }),
      ),
    ).toBe("select-previous");
    expect(
      shouldHandleArrangementTrackKey(
        trackKeyInput({ key: "ArrowDown", repeat: true }),
      ),
    ).toBe("select-next");
  });

  it("ignores shortcuts when modifiers are pressed", () => {
    for (const modifier of ["metaKey", "ctrlKey", "altKey", "shiftKey"] as const) {
      expect(
        shouldHandleArrangementTrackKey(
          trackKeyInput({ key: "m", [modifier]: true }),
        ),
      ).toBeNull();
      expect(
        shouldHandleArrangementTrackKey(
          trackKeyInput({ key: "Escape", [modifier]: true }),
        ),
      ).toBeNull();
    }
    for (const modifier of ["metaKey", "ctrlKey", "altKey"] as const) {
      expect(
        shouldHandleArrangementTrackKey(
          trackKeyInput({ key: "ArrowDown", [modifier]: true }),
        ),
      ).toBeNull();
    }
  });

  it("handles shift+arrow as selection extension", () => {
    expect(
      shouldHandleArrangementTrackKey(
        trackKeyInput({ key: "ArrowUp", shiftKey: true }),
      ),
    ).toBe("extend-previous");
    expect(
      shouldHandleArrangementTrackKey(
        trackKeyInput({ key: "ArrowDown", shiftKey: true, repeat: true }),
      ),
    ).toBe("extend-next");
    expect(
      shouldHandleArrangementTrackKey(
        trackKeyInput({ key: "ArrowDown", shiftKey: true, metaKey: true }),
      ),
    ).toBeNull();
  });

  it("ignores shortcuts in text-entry targets", () => {
    expect(
      shouldHandleArrangementTrackKey(
        trackKeyInput({ key: "m", target: node("INPUT") }),
      ),
    ).toBeNull();
    expect(
      shouldHandleArrangementTrackKey(
        trackKeyInput({ key: "s", target: node("TEXTAREA") }),
      ),
    ).toBeNull();
    expect(
      shouldHandleArrangementTrackKey(
        trackKeyInput({ key: "ArrowDown", target: node("SELECT") }),
      ),
    ).toBeNull();
    expect(
      shouldHandleArrangementTrackKey(
        trackKeyInput({
          key: "m",
          target: node("DIV", { isContentEditable: true }),
        }),
      ),
    ).toBeNull();
    expect(
      shouldHandleArrangementTrackKey(
        trackKeyInput({
          key: "ArrowUp",
          target: node("SPAN", {
            parent: node("DIV", { isContentEditable: true }),
          }),
        }),
      ),
    ).toBeNull();
  });

  it("ignores shortcuts outside arrangement surface", () => {
    expect(
      shouldHandleArrangementTrackKey(
        trackKeyInput({
          key: "m",
          activeEditingSurface: "piano-roll",
        }),
      ),
    ).toBeNull();
    expect(
      shouldHandleArrangementTrackKey(
        trackKeyInput({
          key: "ArrowDown",
          activeEditingSurface: "piano-roll",
        }),
      ),
    ).toBeNull();
  });
});

describe("resolveExtendedTrackSelection", () => {
  const trackIds = ["track-a", "track-b", "track-c", "track-d"];

  it("returns null when there are no tracks", () => {
    expect(
      resolveExtendedTrackSelection({
        trackIds: [],
        selectedTrackIds: [],
        direction: "next",
      }),
    ).toBeNull();
  });

  it("starts a selection like a plain arrow press when nothing is selected", () => {
    expect(
      resolveExtendedTrackSelection({
        trackIds,
        selectedTrackIds: [],
        direction: "next",
      }),
    ).toEqual(["track-a"]);
    expect(
      resolveExtendedTrackSelection({
        trackIds,
        selectedTrackIds: [],
        direction: "previous",
      }),
    ).toEqual(["track-d"]);
  });

  it("grows the selection from the lead track", () => {
    expect(
      resolveExtendedTrackSelection({
        trackIds,
        selectedTrackIds: ["track-b"],
        direction: "next",
      }),
    ).toEqual(["track-b", "track-c"]);
    expect(
      resolveExtendedTrackSelection({
        trackIds,
        selectedTrackIds: ["track-b", "track-c"],
        direction: "next",
      }),
    ).toEqual(["track-b", "track-c", "track-d"]);
    expect(
      resolveExtendedTrackSelection({
        trackIds,
        selectedTrackIds: ["track-c"],
        direction: "previous",
      }),
    ).toEqual(["track-c", "track-b"]);
  });

  it("shrinks the selection when stepping back toward the anchor", () => {
    expect(
      resolveExtendedTrackSelection({
        trackIds,
        selectedTrackIds: ["track-b", "track-c", "track-d"],
        direction: "previous",
      }),
    ).toEqual(["track-b", "track-c"]);
    expect(
      resolveExtendedTrackSelection({
        trackIds,
        selectedTrackIds: ["track-c", "track-b"],
        direction: "next",
      }),
    ).toEqual(["track-c"]);
  });

  it("does not wrap past the ends of the track list", () => {
    expect(
      resolveExtendedTrackSelection({
        trackIds,
        selectedTrackIds: ["track-c", "track-d"],
        direction: "next",
      }),
    ).toBeNull();
    expect(
      resolveExtendedTrackSelection({
        trackIds,
        selectedTrackIds: ["track-b", "track-a"],
        direction: "previous",
      }),
    ).toBeNull();
  });

  it("ignores selected ids that are not in the track list", () => {
    expect(
      resolveExtendedTrackSelection({
        trackIds,
        selectedTrackIds: ["missing", "track-b"],
        direction: "next",
      }),
    ).toEqual(["track-b", "track-c"]);
    expect(
      resolveExtendedTrackSelection({
        trackIds,
        selectedTrackIds: ["missing"],
        direction: "next",
      }),
    ).toEqual(["track-a"]);
  });
});

describe("resolveNextTrackIndex", () => {
  const trackIds = ["track-a", "track-b", "track-c", "track-d"];

  it("returns null when there are no tracks", () => {
    expect(
      resolveNextTrackIndex({
        trackIds: [],
        selectedTrackIds: [],
        direction: "next",
      }),
    ).toBeNull();
    expect(
      resolveNextTrackIndex({
        trackIds: [],
        selectedTrackIds: ["track-a"],
        direction: "previous",
      }),
    ).toBeNull();
  });

  it("starts at first or last track when nothing is selected", () => {
    expect(
      resolveNextTrackIndex({
        trackIds,
        selectedTrackIds: [],
        direction: "next",
      }),
    ).toBe(0);
    expect(
      resolveNextTrackIndex({
        trackIds,
        selectedTrackIds: [],
        direction: "previous",
      }),
    ).toBe(3);
  });

  it("navigates from the first selected track in project order", () => {
    expect(
      resolveNextTrackIndex({
        trackIds,
        selectedTrackIds: ["track-c", "track-a"],
        direction: "next",
      }),
    ).toBe(1);
    expect(
      resolveNextTrackIndex({
        trackIds,
        selectedTrackIds: ["track-c", "track-a"],
        direction: "previous",
      }),
    ).toBe(3);
  });

  it("wraps around at the ends of the track list", () => {
    expect(
      resolveNextTrackIndex({
        trackIds,
        selectedTrackIds: ["track-d"],
        direction: "next",
      }),
    ).toBe(0);
    expect(
      resolveNextTrackIndex({
        trackIds,
        selectedTrackIds: ["track-a"],
        direction: "previous",
      }),
    ).toBe(3);
  });

  it("steps through adjacent tracks for a single selection", () => {
    expect(
      resolveNextTrackIndex({
        trackIds,
        selectedTrackIds: ["track-b"],
        direction: "next",
      }),
    ).toBe(2);
    expect(
      resolveNextTrackIndex({
        trackIds,
        selectedTrackIds: ["track-b"],
        direction: "previous",
      }),
    ).toBe(0);
  });

  it("ignores selected ids that are not in the track list", () => {
    expect(
      resolveNextTrackIndex({
        trackIds,
        selectedTrackIds: ["missing", "track-b"],
        direction: "next",
      }),
    ).toBe(2);
    expect(
      resolveNextTrackIndex({
        trackIds,
        selectedTrackIds: ["missing"],
        direction: "next",
      }),
    ).toBe(0);
    expect(
      resolveNextTrackIndex({
        trackIds,
        selectedTrackIds: ["missing"],
        direction: "previous",
      }),
    ).toBe(3);
  });
});
