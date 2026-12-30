import { expect, it } from "vitest";

import { searchPresets } from "./search-presets";

const find = (presets: string[], words: string, most = 10) => searchPresets(presets, words, most).found;

it("puts the right kind of sound first, however its maker wrote it", () => {
  const presets = ["Bass/BA Warm Sub", "Bass/BA Deep", "Dream/BTD_PD_Venus", "Dream/PAD - Warm Sky", "Pads/Untold"];
  expect(searchPresets(presets, "Warm pad", 10)).toEqual({
    found: ["Dream/PAD - Warm Sky", "Dream/BTD_PD_Venus", "Pads/Untold", "Bass/BA Warm Sub"],
    count: 4,
  });
});

it("goes by the first kind in a name, and by the folder only where there is none", () => {
  const presets = ["Future Bass/PL Bubble", "Future Bass/Evil", "Pads/BA Bass Pad", "Leads/SYN - Chords"];
  expect(find(presets, "bass")).toEqual(["Future Bass/Evil", "Pads/BA Bass Pad"]);
  expect(find(presets, "pads")).toEqual([]);
  expect(find(presets, "future bass chords")).toEqual(["Leads/SYN - Chords", "Pads/BA Bass Pad"]);
});

it("tells words apart from parts of others, but finds long ones inside names", () => {
  const presets = ["A/PD Paddling Pool", "A/BA Subtle", "A/BA Sub 1", "A/SY PopSuperSaw", "A/808-Kick"];
  expect(find(presets, "sub")[0]).toBe("A/BA Sub 1");
  expect(find(presets, "supersaw")).toEqual(["A/SY PopSuperSaw"]);
  expect(find(presets, "808")[0]).toBe("A/808-Kick");
});

it("shares the room between what has only the kind and what has only the words", () => {
  const leads = Array.from({ length: 100 }, (_, index) => `Leads/LD ${index}`);
  const others = ["Synth/SY Supersaw", "Pads/PD Supersaw"];
  expect(find([...leads, ...others], "supersaw lead", 6)).toEqual([
    "Leads/LD 0", "Leads/LD 25", "Leads/LD 50", "Leads/LD 75", ...others,
  ]);
  expect(find(others, "supersaw lead", 6)).toEqual(others);
  expect(find(["Pack/PL Big Bells", "Pack/BL Tin", "Bells/PD Air"], "bell")).toEqual(["Pack/BL Tin", "Pack/PL Big Bells"]);
});
