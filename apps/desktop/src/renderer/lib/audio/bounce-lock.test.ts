import { afterEach, describe, expect, it } from "vitest";
import { isBounceActive, setBounceActive } from "./bounce-lock";

describe("bounce lock", () => {
  afterEach(() => {
    setBounceActive(false);
  });

  it("starts inactive", () => {
    expect(isBounceActive()).toBe(false);
  });

  it("tracks active bounce sessions", () => {
    setBounceActive(true);
    expect(isBounceActive()).toBe(true);

    setBounceActive(false);
    expect(isBounceActive()).toBe(false);
  });
});
