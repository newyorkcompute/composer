import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "@/lib/project";
import {
  isPointerInsideBottomEditor,
  isPointerInsideComposerPanel,
  isPointerInsideSelectedTracks,
  isPointerInsideSelectionSafeChrome,
  selectionAfterClearingTrackSelection,
} from "./track-selection-outside-click";

type MockElement = {
  dataset: Record<string, string>;
  parent: MockElement | null;
  closest(selector: string): MockElement | null;
};

function mockElement(
  dataset: Record<string, string>,
  parent: MockElement | null = null,
): MockElement {
  const element: MockElement = {
    dataset,
    parent,
    closest(selector: string) {
      let node: MockElement | null = element;
      while (node) {
        const trackId = node.dataset.trackId;
        if (selector === `[data-track-id="${trackId}"]` && trackId) {
          return node;
        }
        if (
          selector === ".editor-piano-roll" &&
          node.dataset.editorPianoRoll === "true"
        ) {
          return node;
        }
        if (selector === ".editor-composer" && node.dataset.editorComposer === "true") {
          return node;
        }
        if (selector === ".editor-transport" && node.dataset.editorTransport === "true") {
          return node;
        }
        node = node.parent;
      }
      return null;
    },
  };
  return element;
}

describe("track-selection-outside-click", () => {
  it("clears track, clip, and note selection while keeping bar range", () => {
    const selection = {
      ...DEMO_PROJECT.selection,
      trackIds: ["trk-drums"],
      clipIds: ["clip-drums-drop1"],
      noteIds: ["n-k1"],
      barRange: { startBar: 0, endBar: 4 },
    };

    expect(selectionAfterClearingTrackSelection(selection)).toEqual({
      ...selection,
      trackIds: [],
      clipIds: [],
      noteIds: [],
    });
  });

  it("returns null when no track is selected", () => {
    expect(
      selectionAfterClearingTrackSelection({
        ...DEMO_PROJECT.selection,
        trackIds: [],
      }),
    ).toBeNull();
  });

  it("detects pointer targets inside the bottom editor", () => {
    const editor = mockElement({ editorPianoRoll: "true" });
    const child = mockElement({}, editor);

    expect(isPointerInsideBottomEditor(child as unknown as EventTarget)).toBe(true);
    expect(isPointerInsideBottomEditor(null)).toBe(false);
  });

  it("detects pointer targets inside the Composer chat panel", () => {
    const composer = mockElement({ editorComposer: "true" });
    const child = mockElement({}, composer);

    expect(isPointerInsideComposerPanel(child as unknown as EventTarget)).toBe(true);
    expect(isPointerInsideComposerPanel(null)).toBe(false);
    expect(isPointerInsideComposerPanel({} as EventTarget)).toBe(false);
  });

  it("keeps the selection when Play is pressed", () => {
    const play = mockElement({}, mockElement({ editorTransport: "true" }));
    expect(isPointerInsideSelectionSafeChrome(play as unknown as EventTarget)).toBe(
      true,
    );
  });

  it("treats bottom editor and Composer panel as selection-safe chrome", () => {
    const composer = mockElement({ editorComposer: "true" });
    const pianoRoll = mockElement({ editorPianoRoll: "true" });
    const outside = mockElement({});

    expect(
      isPointerInsideSelectionSafeChrome(composer as unknown as EventTarget),
    ).toBe(true);
    expect(
      isPointerInsideSelectionSafeChrome(pianoRoll as unknown as EventTarget),
    ).toBe(true);
    expect(
      isPointerInsideSelectionSafeChrome(outside as unknown as EventTarget),
    ).toBe(false);
  });

  it("detects pointer targets inside selected track rows", () => {
    const header = mockElement({ trackId: "trk-drums" });
    const child = mockElement({}, header);

    expect(isPointerInsideSelectedTracks(child as unknown as EventTarget, ["trk-drums"])).toBe(
      true,
    );
    expect(isPointerInsideSelectedTracks(child as unknown as EventTarget, ["trk-lead"])).toBe(
      false,
    );
    expect(isPointerInsideSelectedTracks(null, ["trk-drums"])).toBe(false);
  });
});
