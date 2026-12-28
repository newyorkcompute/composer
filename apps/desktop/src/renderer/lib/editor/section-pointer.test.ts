import { describe, expect, it } from "vitest";
import { barFromLaneClientX } from "./section-pointer";

describe("section pointer positions", () => {
  it("converts lane client X to the clicked bar", () => {
    expect(barFromLaneClientX(96, 0, 4, 24, 48)).toBe(1);
    expect(barFromLaneClientX(0, 0, 4, 24, 48)).toBe(0);
  });
});
