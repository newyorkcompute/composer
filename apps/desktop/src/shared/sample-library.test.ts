import { describe, expect, it } from "vitest";

import {
  describeSamplePreview,
  entryMatchesInstrumentFilter,
  entryMatchesSearch,
  filterSampleLibraryEntries,
  inferSampleKind,
  listSampleFolder,
  inferSampleTags,
  parseSampleLibraryScanProgress,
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
  });

  it("uses duration for samples without a tempo", () => {
    expect(describeSamplePreview("Drums/Kick_01.wav", 1.2)).toBe("0:01");
    expect(describeSamplePreview("Bass/sub_loop.wav", 2)).toBe("0:02");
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

  it("filters by folder and loop kind", () => {
    const withRoots = [
      entry({
        name: "Kick 01",
        relativePath: "Drums/Kick_01.wav",
        tags: ["Drums"],
        rootPath: "/samples/drums",
      }),
      entry({
        name: "Sub Loop",
        relativePath: "Bass/sub_loop.wav",
        tags: ["Bass"],
        rootPath: "/samples/bass",
      }),
    ];
    expect(
      filterSampleLibraryEntries(withRoots, {
        instrument: "All",
        search: "",
        rootPath: "/samples/drums",
      }).map((item) => item.name),
    ).toEqual(["Kick 01"]);
    expect(
      filterSampleLibraryEntries(withRoots, {
        instrument: "All",
        search: "",
        kind: "loop",
      }).map((item) => item.name),
    ).toEqual(["Sub Loop"]);
  });
});

describe("listSampleFolder", () => {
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

  it("lists the folders at the top of a library", () => {
    const listing = listSampleFolder(samples, "");
    expect(listing.files).toEqual([]);
    expect(listing.folders.map((folder) => folder.name)).toEqual([
      "Dreams Vol 2",
      "Purity Demo",
    ]);
  });

  it("lists the open folder's files and child folders", () => {
    const listing = listSampleFolder(samples, "Dreams Vol 2");
    expect(listing.folders.map((folder) => folder.path)).toEqual([
      "Dreams Vol 2/Audio Samples",
    ]);
    expect(listing.files.map((file) => file.name)).toEqual(["Marimba"]);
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
