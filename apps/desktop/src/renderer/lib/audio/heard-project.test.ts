import { expect, it } from "vitest";
import { DEMO_PROJECT } from "@composer/song";
import { heardProject } from "./heard-project";

const lengthWith = (endBeat: number) =>
  heardProject(DEMO_PROJECT, {
    clipHeardAsRecorded: null,
    heardPart: { startBeat: 0, endBeat, aloneTrackIds: null },
  }).lengthBars;

it("ends the song where the part ends, also in the middle of a bar", () => {
  expect(lengthWith(16)).toBe(4);
  expect(lengthWith(18)).toBe(4.5);
});

it("never makes the song longer for a part that hangs over its end", () => {
  expect(lengthWith(10_000)).toBe(DEMO_PROJECT.lengthBars);
});
