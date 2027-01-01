// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "@composer/song";
import {
  isPointerInsideSelectedTracks,
  isPointerInsideSelectionSafeChrome,
  selectionAfterClearingTrackSelection,
} from "./track-selection-outside-click";

function elementInside(attributes: { className?: string; trackId?: string }): Element {
  const parent = document.createElement("div");
  parent.className = attributes.className ?? "";
  if (attributes.trackId) parent.dataset.trackId = attributes.trackId;
  return parent.appendChild(document.createElement("button"));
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

  it.each([
    ["the bottom editor", "editor-piano-roll"],
    ["the Composer chat panel", "editor-composer"],
    ["the transport bar", "editor-transport"],
    ["the drum pads", "editor-drum-pads"],
    ["the arrangement toolbar", "editor-ruler-gutter"],
    ["the arrangement footer", "editor-arrangement-footer"],
  ])("keeps the selection for presses inside %s", (_label, className) => {
    expect(isPointerInsideSelectionSafeChrome(elementInside({ className }))).toBe(true);
  });

  it("keeps the selection for presses inside a menu, whose items act on it", () => {
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    const item = menu.appendChild(document.createElement("div"));
    expect(isPointerInsideSelectionSafeChrome(item)).toBe(true);
  });

  it("does not treat other targets as selection-safe chrome", () => {
    expect(isPointerInsideSelectionSafeChrome(elementInside({}))).toBe(false);
    expect(isPointerInsideSelectionSafeChrome(window)).toBe(false);
    expect(isPointerInsideSelectionSafeChrome(null)).toBe(false);
  });

  it("detects pointer targets inside selected track rows", () => {
    const child = elementInside({ trackId: "trk-drums" });

    expect(isPointerInsideSelectedTracks(child, ["trk-drums"])).toBe(true);
    expect(isPointerInsideSelectedTracks(child, ["trk-lead"])).toBe(false);
    expect(isPointerInsideSelectedTracks(null, ["trk-drums"])).toBe(false);
  });
});
