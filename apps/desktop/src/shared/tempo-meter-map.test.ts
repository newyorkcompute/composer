import { describe, expect, it } from "vitest";
import {
  barPositionAtBeat,
  beatAfterSeconds,
  beatFromOriginSeconds,
  beatsAtBar,
  createDefaultMeterMap,
  createDefaultTempoMap,
  deleteMeterMapPoint,
  deleteTempoMapPoint,
  meterAtBar,
  meterAtBeat,
  normalizeMeterMap,
  normalizeTempoMap,
  projectLengthBeats,
  secondsBetweenBeats,
  secondsFromOriginToBeat,
  setOriginTempo,
  setOriginTimeSignature,
  tempoAtBeat,
  upsertMeterMapPoint,
  upsertTempoMapPoint,
} from "./tempo-meter-map";

describe("tempo-meter-map defaults", () => {
  it("creates origin tempo and meter points", () => {
    const tempoMap = createDefaultTempoMap(128);
    expect(tempoMap).toHaveLength(1);
    expect(tempoMap[0]).toMatchObject({ beat: 0, bpm: 128 });

    const meterMap = createDefaultMeterMap({ beatsPerBar: 3, beatUnit: 4 });
    expect(meterMap).toHaveLength(1);
    expect(meterMap[0]).toMatchObject({
      bar: 0,
      timeSignature: { beatsPerBar: 3, beatUnit: 4 },
    });
  });

  it("normalizes missing maps from fallbacks", () => {
    expect(normalizeTempoMap(undefined, 100)[0]?.bpm).toBe(100);
    expect(normalizeMeterMap([], { beatsPerBar: 5, beatUnit: 8 })[0]?.timeSignature).toEqual({
      beatsPerBar: 5,
      beatUnit: 8,
    });
  });
});

describe("tempo lookup and timing", () => {
  const map = normalizeTempoMap(
    [
      { id: "a", beat: 0, bpm: 120 },
      { id: "b", beat: 4, bpm: 60 },
      { id: "c", beat: 8, bpm: 240 },
    ],
    120,
  );

  it("resolves tempo at beat with step changes", () => {
    expect(tempoAtBeat(map, 0)).toBe(120);
    expect(tempoAtBeat(map, 3.9)).toBe(120);
    expect(tempoAtBeat(map, 4)).toBe(60);
    expect(tempoAtBeat(map, 10)).toBe(240);
  });

  it("converts beats to seconds piecewise", () => {
    // 4 beats at 120bpm = 2s, then 4 beats at 60bpm = 4s → 6s at beat 8
    expect(secondsFromOriginToBeat(map, 4)).toBeCloseTo(2);
    expect(secondsFromOriginToBeat(map, 8)).toBeCloseTo(6);
    expect(secondsBetweenBeats(map, 4, 8)).toBeCloseTo(4);
  });

  it("inverts seconds back to beats", () => {
    expect(beatFromOriginSeconds(map, 2)).toBeCloseTo(4);
    expect(beatFromOriginSeconds(map, 6)).toBeCloseTo(8);
    expect(beatAfterSeconds(map, 4, 4)).toBeCloseTo(8);
  });
});

describe("meter lookup and bar/beat conversion", () => {
  const map = normalizeMeterMap(
    [
      { id: "a", bar: 0, timeSignature: { beatsPerBar: 4, beatUnit: 4 } },
      { id: "b", bar: 2, timeSignature: { beatsPerBar: 3, beatUnit: 4 } },
      { id: "c", bar: 5, timeSignature: { beatsPerBar: 4, beatUnit: 4 } },
    ],
    { beatsPerBar: 4, beatUnit: 4 },
  );

  it("resolves meter at bar and beat", () => {
    expect(meterAtBar(map, 0)).toEqual({ beatsPerBar: 4, beatUnit: 4 });
    expect(meterAtBar(map, 2)).toEqual({ beatsPerBar: 3, beatUnit: 4 });
    expect(meterAtBar(map, 4)).toEqual({ beatsPerBar: 3, beatUnit: 4 });
    expect(meterAtBeat(map, 8)).toEqual({ beatsPerBar: 3, beatUnit: 4 });
  });

  it("accumulates beats across meter changes", () => {
    // bars 0-2: 8 beats, bars 2-5: 9 beats → bar 5 starts at beat 17
    expect(beatsAtBar(map, 0)).toBe(0);
    expect(beatsAtBar(map, 2)).toBe(8);
    expect(beatsAtBar(map, 5)).toBe(17);
    expect(projectLengthBeats(5, map)).toBe(17);
  });

  it("maps beats back to bar positions", () => {
    expect(barPositionAtBeat(map, 0)).toBeCloseTo(0);
    expect(barPositionAtBeat(map, 8)).toBeCloseTo(2);
    expect(barPositionAtBeat(map, 9.5)).toBeCloseTo(2.5);
    expect(barPositionAtBeat(map, 17)).toBeCloseTo(5);
  });
});

describe("tempo/meter mutations", () => {
  it("updates origin tempo and rejects deleting origin", () => {
    const map = createDefaultTempoMap(120);
    const updated = setOriginTempo(map, 140);
    expect(updated.changed).toBe(true);
    expect(updated.tempoMap[0]?.bpm).toBe(140);

    const deleted = deleteTempoMapPoint(updated.tempoMap, updated.tempoMap[0]!.id);
    expect(deleted.changed).toBe(false);
    expect(deleted.reason).toBe("origin_locked");
  });

  it("upserts mid-song tempo points by beat", () => {
    let map = createDefaultTempoMap(120);
    const inserted = upsertTempoMapPoint(map, { beat: 16, bpm: 90 });
    expect(inserted.changed).toBe(true);
    expect(inserted.tempoMap).toHaveLength(2);
    map = inserted.tempoMap;

    const replaced = upsertTempoMapPoint(map, { beat: 16, bpm: 95 });
    expect(replaced.tempoMap).toHaveLength(2);
    expect(tempoAtBeat(replaced.tempoMap, 16)).toBe(95);
  });

  it("keeps the moved point when relocating onto another tempo beat", () => {
    let map = createDefaultTempoMap(120);
    map = upsertTempoMapPoint(map, { id: "tmp-a", beat: 4, bpm: 100 }).tempoMap;
    map = upsertTempoMapPoint(map, { id: "tmp-b", beat: 8, bpm: 90 }).tempoMap;

    const moved = upsertTempoMapPoint(map, { id: "tmp-a", beat: 8, bpm: 150 });
    expect(moved.changed).toBe(true);
    expect(moved.tempoMap.map((point) => point.id)).toEqual([
      map[0]!.id,
      "tmp-a",
    ]);
    expect(tempoAtBeat(moved.tempoMap, 8)).toBe(150);
  });

  it("updates origin and removes the source when a point moves to beat 0", () => {
    let map = createDefaultTempoMap(120);
    map = upsertTempoMapPoint(map, { id: "tmp-a", beat: 4, bpm: 100 }).tempoMap;

    const moved = upsertTempoMapPoint(map, { id: "tmp-a", beat: 0, bpm: 150 });
    expect(moved.tempoMap).toHaveLength(1);
    expect(moved.tempoMap[0]?.bpm).toBe(150);
  });

  it("upserts and deletes meter points", () => {
    let map = createDefaultMeterMap({ beatsPerBar: 4, beatUnit: 4 });
    const inserted = upsertMeterMapPoint(map, {
      bar: 8,
      timeSignature: { beatsPerBar: 3, beatUnit: 4 },
    });
    expect(inserted.changed).toBe(true);
    map = inserted.meterMap;
    expect(meterAtBar(map, 8).beatsPerBar).toBe(3);

    const origin = setOriginTimeSignature(map, { beatsPerBar: 4, beatUnit: 8 });
    expect(origin.meterMap[0]?.timeSignature.beatUnit).toBe(8);

    const deleted = deleteMeterMapPoint(origin.meterMap, origin.meterMap[1]!.id);
    expect(deleted.changed).toBe(true);
    expect(deleted.meterMap).toHaveLength(1);
  });
});
