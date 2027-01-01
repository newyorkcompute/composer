import { describe, expect, it } from "vitest";

import {
  buildSampleTree,
  describeSampleBriefly,
  describeSamplePreview,
  entryMatchesInstrumentFilter,
  entryMatchesSearch,
  filterSampleLibraryEntries,
  inferSampleKind,
  inferSampleTags,
  nameGeneratedSamples,
  parseSampleLibraryScanProgress,
  shortPromptName,
  type SampleLibraryEntry,
} from "./sample-library";

function entry(
  partial: Partial<SampleLibraryEntry> &
    Pick<SampleLibraryEntry, "name" | "relativePath" | "tags">,
): SampleLibraryEntry {
  return {
    id: partial.id ?? "id",
    absolutePath: partial.absolutePath ?? `/samples/${partial.relativePath}`,
    rootPath: partial.rootPath ?? "/samples",
    extension: partial.extension ?? "wav",
    ...partial,
  };
}

describe("inferSampleTags", () => {
  it("maps drum keywords from path and filename", () => {
    expect(inferSampleTags("Drums/Kick_01.wav")).toEqual(["Drums"]);
    expect(inferSampleTags("loops/snare-tight.wav")).toEqual(["Drums"]);
  });

  it("maps bass, keys, guitar, vocals, and fx", () => {
    expect(inferSampleTags("Bass/subbass_loop.wav")).toContain("Bass");
    expect(inferSampleTags("Keys/Rhodes Pad.wav")).toContain("Keys");
    expect(inferSampleTags("Guitars/acoustic_strum.wav")).toContain("Guitar");
    expect(inferSampleTags("Vox/choir_ah.wav")).toContain("Vocals");
    expect(inferSampleTags("FX/impact_hit.wav")).toContain("FX");
  });

  it("falls back to Other when nothing matches", () => {
    expect(inferSampleTags("misc/untitled_01.wav")).toEqual(["Other"]);
  });

  it("can match multiple tags", () => {
    const tags = inferSampleTags("Bass/synth_bass_808.wav");
    expect(tags).toEqual(expect.arrayContaining(["Bass", "Keys"]));
  });
});

describe("describeSamplePreview", () => {
  it("describes a loop from its tempo, length, and key", () => {
    expect(describeSamplePreview("beats/Beat_128bpm.wav", 8)).toBe("128 bpm · 4 Bars");
    expect(describeSamplePreview("pads/Pad_140bpm_F#.wav", null)).toBe("140 bpm · F#");
    expect(describeSamplePreview("loops/Chord_Am.wav", null)).toBe("Am");
    expect(describeSamplePreview("Lo-fi/100.98bpm.wav", 9.5)).toBe("100.98 bpm · 4 Bars");
  });

  it("uses duration for samples without a tempo", () => {
    expect(describeSamplePreview("Drums/Kick_01.wav", 1.2)).toBe("0:01");
    expect(describeSamplePreview("Bass/sub_loop.wav", 2)).toBe("0:02");
  });
});

describe("names of generated samples", () => {
  it.each([
    ["Synth Arp: a shimmering arpeggio, 110 BPM", "Synth Arp"],
    ["lead vocal: A very sparse vocal", "Lead vocal"],
    ["Psychedelic surf-rock with spring reverb", "Psychedelic surf-rock"],
    ["A short calm instrumental, soft piano", "Short calm instrumental"],
    ["Drums at 92.5 BPM. No cymbals", "Drums at 92.5 BPM"],
    ["A long sentence that only has a colon here: piano", "Long sentence"],
    ["Rain", "Rain"],
    [": ", ": "],
  ])("shortens %j to %j", (prompt, name) => {
    expect(shortPromptName(prompt)).toBe(name);
  });

  it.each([
    [["Bells: brighter", "Kick", "Bells: glassy"], ["Bells 2", "Kick", "Bells"]],
    [["Bells: loud", "Bells 2: bright", "Bells: soft"], ["Bells 3", "Bells 2", "Bells"]],
  ])("numbers those of %j that share a name, from the oldest on", (prompts, names) => {
    const named = nameGeneratedSamples(
      prompts.map((prompt) => ({
        ...entry({ name: prompt, relativePath: "a.wav", tags: ["Other"] }),
        generated: { prompt, providerId: null, durationMs: null, createdAt: "2026-12-25T12:00:00Z" },
      })),
    );
    expect(named.map(({ name }) => name)).toEqual(names);
  });

  it.each([
    [{ relativePath: "Break 92.4bpm Am.wav" }, "92 bpm"],
    [{ relativePath: "Pad_F#m.wav" }, "F#m"],
    [{ relativePath: "Rim.wav" }, null],
  ])("describes %j briefly as %j", (sample, brief) => {
    expect(describeSampleBriefly(sample)).toBe(brief);
  });
});

describe("inferSampleKind", () => {
  it("treats loop and bpm names as loops", () => {
    expect(inferSampleKind("Bass/subbass_loop.wav")).toBe("loop");
    expect(inferSampleKind("beats/Beat_128bpm.wav")).toBe("loop");
  });

  it("treats hits and unlabeled files as one-shots", () => {
    expect(inferSampleKind("FX/impact_hit.wav")).toBe("one-shot");
    expect(inferSampleKind("Drums/Kick_01.wav")).toBe("one-shot");
  });

  it("lets a loop filename win over a one-shot folder", () => {
    expect(inferSampleKind("oneshots/chord_loop.wav")).toBe("loop");
  });
});

describe("filter helpers", () => {
  const catalog = [
    entry({
      name: "Kick 01",
      relativePath: "Drums/Kick_01.wav",
      tags: ["Drums"],
    }),
    entry({
      name: "Sub Bass",
      relativePath: "Bass/sub.wav",
      tags: ["Bass"],
    }),
    entry({
      name: "Noise Sweep",
      relativePath: "FX/noise_sweep.wav",
      tags: ["FX"],
    }),
  ];

  it("filters by instrument tag", () => {
    expect(
      filterSampleLibraryEntries(catalog, {
        instrument: "Drums",
        search: "",
      }),
    ).toHaveLength(1);
    expect(
      entryMatchesInstrumentFilter(catalog[0], "All"),
    ).toBe(true);
  });

  it("filters by search across name and path", () => {
    expect(entryMatchesSearch(catalog[0], "kick")).toBe(true);
    expect(entryMatchesSearch(catalog[1], "drums")).toBe(false);
    expect(
      filterSampleLibraryEntries(catalog, {
        instrument: "All",
        search: "fx",
      }).map((item) => item.name),
    ).toEqual(["Noise Sweep"]);
  });

  it("filters by loop kind", () => {
    const samples = [
      entry({
        name: "Kick 01",
        relativePath: "Drums/Kick_01.wav",
        tags: ["Drums"],
      }),
      entry({
        name: "Sub Loop",
        relativePath: "Bass/sub_loop.wav",
        tags: ["Bass"],
      }),
    ];
    expect(
      filterSampleLibraryEntries(samples, {
        instrument: "All",
        search: "",
        kind: "loop",
      }).map((item) => item.name),
    ).toEqual(["Sub Loop"]);
  });
});

describe("buildSampleTree", () => {
  const samples = [
    entry({
      name: "Bob",
      relativePath: "Dreams Vol 2/Audio Samples/Bob.wav",
      tags: ["Bass"],
    }),
    entry({
      name: "Marimba",
      relativePath: "Dreams Vol 2/Marimba.wav",
      tags: ["Keys"],
    }),
    entry({
      name: "Freeze",
      relativePath: "Purity Demo/Samples/Freeze.wav",
      tags: ["Other"],
    }),
  ];

  it("puts each sample in its own folder", () => {
    const tree = buildSampleTree(samples);
    expect(tree.files).toEqual([]);
    expect(tree.folders.map((folder) => folder.name)).toEqual(["Dreams Vol 2", "Purity Demo"]);

    const [dreams] = tree.folders;
    expect(dreams?.files.map((file) => file.name)).toEqual(["Marimba"]);
    expect(dreams?.folders.map((folder) => folder.name)).toEqual(["Audio Samples"]);
    expect(dreams?.folders[0]?.files.map((file) => file.name)).toEqual(["Bob"]);
  });

  it("orders samples by the numbers in their names, and accepts Windows paths", () => {
    const tree = buildSampleTree(
      ["109bpm", "92bpm", "93.8bpm"].map((name) =>
        entry({ name, relativePath: `Lo-fi\\${name}.wav`, tags: ["Other"] }),
      ),
    );
    expect(tree.folders[0]?.files.map((file) => file.name)).toEqual(["92bpm", "93.8bpm", "109bpm"]);
  });
});

describe("parseSampleLibraryScanProgress", () => {
  it("accepts a count while the total is still unknown", () => {
    expect(parseSampleLibraryScanProgress({ indexed: 0, found: 4, total: null })).toEqual({
      indexed: 0,
      found: 4,
      total: null,
    });
  });

  it("rejects partial and non-integer updates", () => {
    expect(parseSampleLibraryScanProgress({ indexed: 1, total: 2 })).toBeNull();
    expect(parseSampleLibraryScanProgress({ indexed: 1.5, found: 2, total: 2 })).toBeNull();
    expect(parseSampleLibraryScanProgress({ indexed: -1, found: 0, total: null })).toBeNull();
    expect(parseSampleLibraryScanProgress({ indexed: 1, found: 1, total: "2" })).toBeNull();
    expect(parseSampleLibraryScanProgress(null)).toBeNull();
  });
});
