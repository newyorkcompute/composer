import { describe, expect, it } from "vitest";

import { NOTE_NAMES, SCALE_NAMES } from "./music-theory";
import { NOTE_NAMES as rendererNoteNames, SCALE_NAMES as rendererScaleNames } from "@/lib/project/types";

describe("music-theory constants", () => {
  it("exports canonical note and scale name lists", () => {
    expect(NOTE_NAMES).toHaveLength(12);
    expect(SCALE_NAMES).toHaveLength(9);
    expect(NOTE_NAMES[0]).toBe("C");
    expect(SCALE_NAMES[0]).toBe("major");
  });

  it("matches renderer re-exports for compatibility", () => {
    expect(rendererNoteNames).toEqual(NOTE_NAMES);
    expect(rendererScaleNames).toEqual(SCALE_NAMES);
  });
});
