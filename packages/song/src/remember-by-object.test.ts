import { expect, it, vi } from "vitest";
import { rememberByObject } from "./remember-by-object";

it("reads each object once, also when the result is undefined", () => {
  const read = vi.fn((clip: { name?: string }) => clip.name);
  const nameOf = rememberByObject(read);
  const kick = { name: "Kick" };
  const unnamed = {};

  expect([nameOf(kick), nameOf(kick)]).toEqual(["Kick", "Kick"]);
  expect([nameOf(unnamed), nameOf(unnamed)]).toEqual([undefined, undefined]);
  expect(read).toHaveBeenCalledTimes(2);
  expect(nameOf({ name: "Snare" })).toBe("Snare");
});
