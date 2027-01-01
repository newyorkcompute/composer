import { expect, it } from "vitest";
import { isVocalName } from "./layer-mix";

it.each([
  ["Hum 1", true],
  ["LeadVocals", true],
  ["Synth hum", false],
  ["Thumb bass", false],
])("knows whether %s is a voice: %s", (name, expected) => {
  expect(isVocalName(name)).toBe(expected);
});
