import { describe, expect, it } from "vitest";
import { clampVelocity } from "./validation";

describe("clampVelocity", () => {
  it("clamps and rounds velocity to the MIDI range", () => {
    expect(clampVelocity(0)).toBe(1);
    expect(clampVelocity(64.6)).toBe(65);
    expect(clampVelocity(200)).toBe(127);
  });
});
