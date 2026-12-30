import { expect, it } from "vitest";

import { searchPresets } from "./search-presets";

const search = (presets: string[], words: string, most = 10) => searchPresets(presets, words, most);

it("puts the right kind of sound first, however its maker wrote it", () => {
  const presets = ["Bass/BA Warm Sub", "Dream/BTD_PD_Venus", "Dream/PAD - Warm Sky", "Leads/LD Sharp", "Pads/Untold"];
  expect(search(presets, "Warm pad")).toEqual({
    found: ["Dream/PAD - Warm Sky", "Pads/Untold", "Dream/BTD_PD_Venus", "Bass/BA Warm Sub"],
    count: 4,
  });
});

it("goes by the folder only where the name doesn't say what it is", () => {
  const presets = ["Future Bass/PL Bubble", "Future Bass/Evil", "Future Bass/LD Saw"];
  expect(search(presets, "bass").found[0]).toBe("Future Bass/Evil");
  expect(search(presets, "pluck").found).toEqual(["Future Bass/PL Bubble"]);
});

it("shows some of every part of a long list", () => {
  const presets = Array.from({ length: 100 }, (_, index) => `Pads/PD ${index}`);
  expect(search(presets, "pad", 4)).toEqual({ found: ["Pads/PD 0", "Pads/PD 25", "Pads/PD 50", "Pads/PD 75"], count: 100 });
});
