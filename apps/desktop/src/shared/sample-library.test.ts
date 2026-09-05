import { describe, expect, it } from "vitest";

import {
  entryMatchesInstrumentFilter,
  entryMatchesSearch,
  filterSampleLibraryEntries,
  inferSampleTags,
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
});
