import { describe, expect, it } from "vitest";
import type { MidiNote } from "@composer/song";
import {
  VELOCITY_LANE_HEIGHT,
  dragToVelocityDelta,
  velocityNoteAtPoint,
  velocityToBarHeight,
} from "./piano-roll-velocity-lane";

function note(id: string, startBeat: number, velocity: number): MidiNote {
  return { id, pitch: 60, startBeat, durationBeats: 1, velocity };
}

const notes = [note("loud", 8, 120), note("soft", 8, 30), note("later", 10, 90)];

function noteAt(x: number, y: number, selected: string[] = []) {
  return velocityNoteAtPoint({
    notes,
    selectedIds: new Set(selected),
    clipStartBeat: 8,
    pixelsPerBeat: 24,
    x,
    y,
  })?.id;
}

describe("velocity lane", () => {
  it("moves a bar's top with the pointer", () => {
    const upTenPx = dragToVelocityDelta(-10);
    expect(velocityToBarHeight(60 + upTenPx) - velocityToBarHeight(60)).toBeCloseTo(10, 0);
    expect(velocityToBarHeight(127)).toBeLessThan(VELOCITY_LANE_HEIGHT);
  });

  it("grabs the nearest bar, or nothing between bars", () => {
    expect(noteAt(46, 20)).toBe("later");
    expect(noteAt(24, 20)).toBeUndefined();
  });

  it("picks the bar of a chord that ends nearest the pointer, unless one is selected", () => {
    expect(noteAt(1, 6)).toBe("loud");
    expect(noteAt(1, 40)).toBe("soft");
    expect(noteAt(1, 40, ["loud"])).toBe("loud");
  });
});
