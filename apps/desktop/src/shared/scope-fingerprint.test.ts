import { describe, expect, it } from "vitest";

import { buildScopeFingerprint } from "@composer/desktop/shared/scope-fingerprint";

describe("buildScopeFingerprint", () => {
  it("is stable regardless of input order", () => {
    const a = buildScopeFingerprint({
      trackIds: ["trk-b", "trk-a"],
      clipIds: ["clip-2", "clip-1"],
      noteIds: ["n-2", "n-1"],
      barRange: { startBar: 8, endBar: 16 },
    });
    const b = buildScopeFingerprint({
      trackIds: ["trk-a", "trk-b"],
      clipIds: ["clip-1", "clip-2"],
      noteIds: ["n-1", "n-2"],
      barRange: { startBar: 8, endBar: 16 },
    });
    expect(a).toBe(b);
    expect(a).toContain("trk-a|trk-b");
    expect(a).toContain("br:8-16");
  });

  it("changes when selection changes", () => {
    const base = buildScopeFingerprint({
      trackIds: [],
      clipIds: ["clip-drums-drop1"],
      noteIds: [],
      barRange: { startBar: 8, endBar: 16 },
    });
    const changed = buildScopeFingerprint({
      trackIds: [],
      clipIds: ["clip-lead-hook"],
      noteIds: [],
      barRange: { startBar: 8, endBar: 16 },
    });
    expect(base).not.toBe(changed);
  });

  it("hashes oversized fingerprints with a 128-bit digest", () => {
    const fingerprint = buildScopeFingerprint({
      trackIds: Array.from({ length: 40 }, (_, i) => `track-${i}`),
      clipIds: Array.from({ length: 40 }, (_, i) => `clip-${i}`),
      noteIds: Array.from({ length: 40 }, (_, i) => `note-${i}`),
      barRange: { startBar: 0, endBar: 128 },
    });
    expect(fingerprint.startsWith("h:")).toBe(true);
    expect(fingerprint).toHaveLength(34);
    expect(fingerprint.slice(2)).toMatch(/^[0-9a-f]{32}$/);
    expect(fingerprint.length).toBeLessThanOrEqual(512);
  });

  it("hashes thousands of ids quickly with bounded output", () => {
    const started = performance.now();
    const fingerprint = buildScopeFingerprint({
      trackIds: Array.from({ length: 2000 }, (_, i) => `track-${i}`),
      clipIds: Array.from({ length: 2000 }, (_, i) => `clip-${i}`),
      noteIds: Array.from({ length: 2000 }, (_, i) => `note-${i}`),
      barRange: { startBar: 0, endBar: 4096 },
    });
    const elapsed = performance.now() - started;
    expect(fingerprint.startsWith("h:")).toBe(true);
    expect(fingerprint).toHaveLength(34);
    expect(elapsed).toBeLessThan(500);
  });

  it("produces different hashes for different large selections", () => {
    const a = buildScopeFingerprint({
      trackIds: Array.from({ length: 50 }, (_, i) => `track-a-${i}`),
      clipIds: [],
      noteIds: [],
      barRange: null,
    });
    const b = buildScopeFingerprint({
      trackIds: Array.from({ length: 50 }, (_, i) => `track-b-${i}`),
      clipIds: [],
      noteIds: [],
      barRange: null,
    });
    expect(a).not.toBe(b);
  });
});
