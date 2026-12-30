import { describe, expect, it } from "vitest";
import {
  createPluginInsert,
  createTrackInsert,
  MAX_TRACK_INSERTS,
  moveTrackInsert,
  trackInsertsSchema,
  updateTrackInsert,
  withPluginStatesOf,
} from "./track-inserts";

const eq = createTrackInsert("eq", "a");
const compressor = createTrackInsert("compressor", "b");
const reverb = createTrackInsert("reverb", "c");
const inserts = [eq, compressor, reverb];

describe("trackInsertsSchema", () => {
  const accepts = (value: unknown) => trackInsertsSchema.safeParse(value).success;

  it("accepts devices in any order, also two of a kind", () => {
    expect(accepts([])).toBe(true);
    expect(accepts([reverb, eq, { ...eq, id: "d" }])).toBe(true);
  });

  it("accepts plugins, with their settings or without", () => {
    const plugin = createPluginInsert("Kickstart");
    expect(accepts([eq, plugin, { ...plugin, id: "other", state: "c3RhdGU=" }])).toBe(true);
    expect(accepts([{ ...plugin, sidechainTrackId: "kick" }])).toBe(true);
  });

  it("lets only a compressor and a plugin listen to another track", () => {
    expect(accepts([{ ...compressor, sidechainTrackId: "kick" }])).toBe(true);
    expect(accepts([{ ...eq, sidechainTrackId: "kick" }])).toBe(false);
  });

  it.each([
    ["an unknown device", [{ ...eq, type: "vocoder" }]],
    ["an unknown setting", [{ ...eq, extra: 1 }]],
    ["a setting out of range", [{ ...eq, lowDb: 99 }]],
    ["a setting that is no number", [{ ...eq, lowDb: Number.NaN }]],
    ["two devices with one id", [eq, { ...reverb, id: eq.id }]],
    [
      "too many devices",
      Array.from({ length: MAX_TRACK_INSERTS + 1 }, (_, index) => ({ ...eq, id: `${index}` })),
    ],
  ])("rejects %s", (_, value) => {
    expect(accepts(value)).toBe(false);
  });
});

describe("updateTrackInsert", () => {
  it("changes one device and keeps its settings in range", () => {
    expect(updateTrackInsert(inserts, eq, { lowDb: 99, highDb: Number.NaN, bypass: true })).toEqual(
      [{ ...eq, lowDb: 12, bypass: true }, compressor, reverb],
    );
  });
});

describe("withPluginStatesOf", () => {
  it("keeps what plugins were set to while something else about the devices changed", () => {
    const plugin = createPluginInsert("Kickstart", "pump");
    const current = [eq, { ...plugin, state: "bmV3" }];
    expect(withPluginStatesOf([{ ...plugin, state: "b2xk" }, reverb], current)).toEqual([
      { ...plugin, state: "bmV3" },
      reverb,
    ]);
  });
});

describe("moveTrackInsert", () => {
  const order = (id: string, toIndex: number) =>
    moveTrackInsert(inserts, id, toIndex).map((insert) => insert.id);

  it("moves a device along the row, and stops at its ends", () => {
    expect(order("a", 1)).toEqual(["b", "a", "c"]);
    expect(order("c", -1)).toEqual(["c", "a", "b"]);
    expect(order("a", 9)).toEqual(["b", "c", "a"]);
    expect(moveTrackInsert(inserts, "missing", 0)).toBe(inserts);
  });
});
