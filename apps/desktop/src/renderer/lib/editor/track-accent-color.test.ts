import { describe, expect, it } from "vitest";
import { PALETTE } from "@/lib/ui/palette";
import {
  deriveTrackHeaderAccentFromClips,
  resolveTrackAccentColor,
  resolveTrackHeaderAccentColor,
  trackAccentSlot,
  TRACK_ACCENT_SLOT_COUNT,
} from "./track-accent-color";

describe("trackAccentSlot", () => {
  const projectIds = ["trk-drums", "trk-chords", "trk-lead", "trk-bass"];

  it("is stable for the same track id within a project", () => {
    expect(trackAccentSlot("trk-drums", projectIds)).toBe(
      trackAccentSlot("trk-drums", projectIds),
    );
  });

  it("stays within the accent palette", () => {
    for (const id of projectIds) {
      const slot = trackAccentSlot(id, projectIds);
      expect(slot).toBeGreaterThanOrEqual(0);
      expect(slot).toBeLessThan(TRACK_ACCENT_SLOT_COUNT);
    }
  });

  it("does not depend on visual list order — only the id set", () => {
    const visualOrder = ["trk-lead", "trk-drums", "trk-bass", "trk-chords"];
    const reordered = ["trk-bass", "trk-chords", "trk-drums", "trk-lead"];
    for (const id of projectIds) {
      expect(trackAccentSlot(id, visualOrder)).toBe(trackAccentSlot(id, reordered));
    }
  });

  it("gives distinct slots to sibling tracks when possible", () => {
    const slots = projectIds.map((id) => trackAccentSlot(id, projectIds));
    expect(new Set(slots).size).toBe(projectIds.length);
  });

  it("falls back to an id hash when no project list is provided", () => {
    expect(trackAccentSlot("trk-drums")).toBe(trackAccentSlot("trk-drums"));
    expect(trackAccentSlot("trk-drums")).toBeGreaterThanOrEqual(0);
    expect(trackAccentSlot("trk-drums")).toBeLessThan(TRACK_ACCENT_SLOT_COUNT);
  });
});

describe("resolveTrackAccentColor", () => {
  it("returns the matching CSS custom property", () => {
    const ids = ["trk-chords", "trk-drums"];
    const slot = trackAccentSlot("trk-chords", ids);
    expect(resolveTrackAccentColor("trk-chords", ids)).toBe(`var(--track-${slot})`);
  });
});

describe("deriveTrackHeaderAccentFromClips", () => {
  it("returns null for empty tracks", () => {
    expect(deriveTrackHeaderAccentFromClips({ clips: [] })).toBeNull();
  });

  it("uses a lone clip override when present", () => {
    expect(
      deriveTrackHeaderAccentFromClips({
        clips: [{ color: PALETTE.red500 }],
      }),
    ).toBe(PALETTE.red500);
  });

  it("returns null for a lone clip without override", () => {
    expect(deriveTrackHeaderAccentFromClips({ clips: [{}] })).toBeNull();
  });

  it("requires every clip to share one color when multiple clips exist", () => {
    expect(
      deriveTrackHeaderAccentFromClips({
        clips: [{ color: PALETTE.red500 }, { color: PALETTE.red500 }],
      }),
    ).toBe(PALETTE.red500);
    expect(
      deriveTrackHeaderAccentFromClips({
        clips: [{ color: PALETTE.red500 }, {}],
      }),
    ).toBeNull();
    expect(
      deriveTrackHeaderAccentFromClips({
        clips: [{ color: PALETTE.red500 }, { color: PALETTE.blue500 }],
      }),
    ).toBeNull();
  });
});

describe("resolveTrackHeaderAccentColor", () => {
  const projectIds = ["trk-a", "trk-b"];

  it("falls back to the stable accent when clips are ambiguous", () => {
    expect(
      resolveTrackHeaderAccentColor({ id: "trk-a", clips: [{}] }, projectIds),
    ).toBe(resolveTrackAccentColor("trk-a", projectIds));
  });

  it("uses the shared clip swatch for a single colored region", () => {
    expect(
      resolveTrackHeaderAccentColor(
        { id: "trk-a", clips: [{ color: PALETTE.red500 }] },
        projectIds,
      ),
    ).toBe(PALETTE.red500);
  });
});
