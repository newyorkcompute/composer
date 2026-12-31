import { expect, it } from "vitest";
import { isSameData } from "./same-data";

it("finds data the same after it was saved and opened", () => {
  const data = { drift: -0, name: undefined, notes: [{ pitch: 60, beat: 1 }] };
  expect(isSameData(data, JSON.parse(JSON.stringify(data)))).toBe(true);
  expect(isSameData(data, { notes: [{ beat: 1, pitch: 60 }], drift: 0 })).toBe(true);
  expect(isSameData(data, { notes: [{ beat: 1, pitch: 61 }], drift: 0 })).toBe(false);
});
