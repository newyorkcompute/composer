import { describe, expect, it } from "vitest";
import {
  createDefaultTrackInserts,
  DEFAULT_TRACK_INSERTS,
  normalizeTrackInserts,
  resetTrackInsert,
  trackInsertsEqual,
  trackInsertsGraphSignature,
  trackInsertsParameterSignature,
  trackInsertsPlaybackSignature,
  trackInsertsSchema,
  TRACK_INSERT_PARAM_SPECS,
  TRACK_INSERT_SLOT_ORDER,
  updateTrackInsertBypass,
  updateTrackInsertParam,
} from "./track-inserts";

describe("track inserts", () => {
  it("creates deeply fresh default inserts", () => {
    const a = createDefaultTrackInserts();
    const b = createDefaultTrackInserts();
    expect(a).toEqual(DEFAULT_TRACK_INSERTS);
    expect(a).not.toBe(b);
    expect(a.eq).not.toBe(b.eq);
    expect(a.compressor).not.toBe(b.compressor);
    expect(a.reverb).not.toBe(b.reverb);
    expect(a).not.toBe(DEFAULT_TRACK_INSERTS);
  });

  it("defines exactly three fixed slots with stable automation targets", () => {
    expect(TRACK_INSERT_SLOT_ORDER).toEqual(["eq", "compressor", "reverb"]);
    for (const slot of TRACK_INSERT_SLOT_ORDER) {
      for (const spec of TRACK_INSERT_PARAM_SPECS[slot]) {
        expect(spec.automationTarget).toBe(`track.insert.${slot}.${spec.name}`);
      }
    }
  });

  it("validates strict schemas and rejects extra keys", () => {
    const valid = createDefaultTrackInserts();
    expect(trackInsertsSchema.safeParse(valid).success).toBe(true);

    expect(
      trackInsertsSchema.safeParse({
        ...valid,
        extra: true,
      }).success,
    ).toBe(false);

    expect(
      trackInsertsSchema.safeParse({
        ...valid,
        eq: { ...valid.eq, extra: 1 },
      }).success,
    ).toBe(false);
  });

  it("rejects non-finite parameter values", () => {
    const inserts = createDefaultTrackInserts();
    expect(
      trackInsertsSchema.safeParse({
        ...inserts,
        eq: { ...inserts.eq, lowDb: Number.NaN },
      }).success,
    ).toBe(false);
  });

  it("updates bypass and clamps typed params", () => {
    let inserts = createDefaultTrackInserts();
    inserts = updateTrackInsertBypass(inserts, "eq", false);
    expect(inserts.eq.bypass).toBe(false);
    expect(updateTrackInsertBypass(inserts, "eq", false)).toBe(inserts);

    const updated = updateTrackInsertParam(inserts, "eq", "lowDb", 99);
    expect(updated?.eq.lowDb).toBe(12);
    expect(updateTrackInsertParam(inserts, "eq", "lowDb", Number.NaN)).toBeNull();
    expect(updateTrackInsertParam(inserts, "eq", "bogus", 1)).toBeNull();
    expect(updateTrackInsertParam(inserts, "compressor", "lowDb", 1)).toBeNull();
  });

  it("compares graph and parameter signatures without JSON equality", () => {
    const a = createDefaultTrackInserts();
    const b = createDefaultTrackInserts();
    expect(trackInsertsGraphSignature(a)).toBe("eq:b|compressor:b:sc=-|reverb:b");
    expect(trackInsertsParameterSignature(a)).toBe(trackInsertsParameterSignature(b));
    expect(trackInsertsEqual(a, b)).toBe(true);

    const tweaked = updateTrackInsertParam(a, "reverb", "wet", 0.5)!;
    expect(trackInsertsGraphSignature(tweaked)).toBe(trackInsertsGraphSignature(a));
    expect(trackInsertsParameterSignature(tweaked)).not.toBe(
      trackInsertsParameterSignature(a),
    );
    expect(trackInsertsPlaybackSignature(tweaked)).not.toBe(
      trackInsertsPlaybackSignature(a),
    );
  });

  it("resets slot params while preserving bypass by default", () => {
    let inserts = createDefaultTrackInserts();
    inserts = updateTrackInsertBypass(inserts, "compressor", false);
    inserts = updateTrackInsertParam(inserts, "compressor", "ratio", 8)!;
    const reset = resetTrackInsert(inserts, "compressor");
    expect(reset.compressor.bypass).toBe(false);
    expect(reset.compressor.ratio).toBe(3);
  });

  it("normalizes unknown input to fresh defaults", () => {
    const normalized = normalizeTrackInserts({ bogus: true });
    expect(normalized).toEqual(DEFAULT_TRACK_INSERTS);
    expect(normalized).not.toBe(DEFAULT_TRACK_INSERTS);
  });

  it("deep-freezes DEFAULT_TRACK_INSERTS against external mutation", () => {
    expect(Object.isFrozen(DEFAULT_TRACK_INSERTS)).toBe(true);
    expect(Object.isFrozen(DEFAULT_TRACK_INSERTS.eq)).toBe(true);
    expect(() => {
      (DEFAULT_TRACK_INSERTS.eq as { lowDb: number }).lowDb = 5;
    }).toThrow();
  });

  it("no-ops hostile slot ids for bypass/param/reset helpers", () => {
    const inserts = createDefaultTrackInserts();
    const hostileSlot = "bogus" as "eq";

    expect(updateTrackInsertBypass(inserts, hostileSlot, false)).toBe(inserts);
    expect(updateTrackInsertParam(inserts, hostileSlot, "lowDb", 6)).toBeNull();
    expect(resetTrackInsert(inserts, hostileSlot)).toBe(inserts);
  });
});
