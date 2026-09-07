import { describe, expect, it } from "vitest";
import { PALETTE } from "./palette";

describe("PALETTE", () => {
  it("pins product 500s used by persisted section colors", () => {
    expect(PALETTE.blue500).toBe("#4f8dff");
    expect(PALETTE.green500).toBe("#66c800");
    expect(PALETTE.yellow500).toBe("#ffd12f");
    expect(PALETTE.red500).toBe("#fc401f");
  });
});
