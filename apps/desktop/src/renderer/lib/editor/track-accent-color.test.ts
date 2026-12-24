import { describe, expect, it } from "vitest";
import { PALETTE } from "@composer/song/palette";
import {
  deriveTrackHeaderAccentFromClips,
  resolveTrackAccentColor,
  resolveTrackHeaderAccentColor,
} from "./track-accent-color";
import { TRACK_ACCENT_SLOT_COUNT } from "@composer/song/track-colors";

describe("resolveTrackAccentColor", () => {
  it("returns the CSS custom property of the track's color", () => {
    expect(resolveTrackAccentColor({ colorSlot: 3 })).toBe("var(--track-3)");
  });

  it("wraps a color saved by a version with more of them", () => {
    expect(resolveTrackAccentColor({ colorSlot: TRACK_ACCENT_SLOT_COUNT + 1 })).toBe(
      "var(--track-1)",
    );
  });
});

describe("deriveTrackHeaderAccentFromClips", () => {
  it("returns null for empty tracks", () => {
    expect(deriveTrackHeaderAccentFromClips({ clips: [] })).toBeNull();
  });

  it("uses a lone clip override when present", () => {
    expect(
      deriveTrackHeaderAccentFromClips({
        clips: [{ color: PALETTE.coral }],
      }),
    ).toBe(PALETTE.coral);
  });

  it("returns null for a lone clip without override", () => {
    expect(deriveTrackHeaderAccentFromClips({ clips: [{}] })).toBeNull();
  });

  it("requires every clip to share one color when multiple clips exist", () => {
    expect(
      deriveTrackHeaderAccentFromClips({
        clips: [{ color: PALETTE.coral }, { color: PALETTE.coral }],
      }),
    ).toBe(PALETTE.coral);
    expect(
      deriveTrackHeaderAccentFromClips({
        clips: [{ color: PALETTE.coral }, {}],
      }),
    ).toBeNull();
    expect(
      deriveTrackHeaderAccentFromClips({
        clips: [{ color: PALETTE.coral }, { color: PALETTE.sky }],
      }),
    ).toBeNull();
  });
});

describe("resolveTrackHeaderAccentColor", () => {
  it("falls back to the track's color when clips are ambiguous", () => {
    expect(resolveTrackHeaderAccentColor({ colorSlot: 2, clips: [{}] })).toBe("var(--track-2)");
  });

  it("uses the shared clip swatch for a single colored region", () => {
    expect(
      resolveTrackHeaderAccentColor({ colorSlot: 2, clips: [{ color: PALETTE.coral }] }),
    ).toBe(PALETTE.coral);
  });
});
