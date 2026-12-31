import { describe, expect, it } from "vitest";
import { moveNotes, startNotes } from "./rising-notes";

const options = { x: 100, y: 200, dotsPerPixel: 0.5, scale: 1, seconds: 11 };

describe("rising notes", () => {
  it("starts with notes in the air, all above the laptop", () => {
    const { notes } = startNotes(options);
    expect(notes.length).toBeGreaterThan(3);
    for (const note of notes) expect(note.y).toBeLessThanOrEqual(options.y);
  });

  it("keeps about as many notes however long the page is open", () => {
    const state = startNotes(options);
    for (let step = 0; step < 6000; step++) moveNotes(state, 0.1);
    expect(state.notes.length).toBeLessThanOrEqual(8);
    expect(state.sparks.length).toBeLessThan(60);
  });
});
