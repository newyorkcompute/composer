import { describe, expect, it } from "vitest";
import {
  clampTrackVolumeDb,
  faderDb,
  formatTrackVolumeDb,
  linearTrackVolumeToDb,
  TRACK_VOLUME_MAX_DB,
  TRACK_VOLUME_MAX_LINEAR,
  TRACK_VOLUME_MIN_DB,
  trackVolumeDbToLinear,
  volumeFromFader,
} from "./track-volume";

describe("track volume conversion", () => {
  it("converts dB to linear gain across the UI range", () => {
    expect(trackVolumeDbToLinear(0)).toBe(1);
    expect(trackVolumeDbToLinear(TRACK_VOLUME_MIN_DB)).toBeCloseTo(
      1e-5,
      12,
    );
    expect(trackVolumeDbToLinear(TRACK_VOLUME_MAX_DB)).toBeCloseTo(
      TRACK_VOLUME_MAX_LINEAR,
      12,
    );
  });

  it("converts linear gain to dB across the UI range", () => {
    expect(linearTrackVolumeToDb(1)).toBe(0);
    expect(linearTrackVolumeToDb(1e-5)).toBeCloseTo(
      TRACK_VOLUME_MIN_DB,
      10,
    );
    expect(linearTrackVolumeToDb(TRACK_VOLUME_MAX_LINEAR)).toBeCloseTo(
      TRACK_VOLUME_MAX_DB,
      10,
    );
  });

  it("clamps values in both conversion directions", () => {
    expect(clampTrackVolumeDb(-120)).toBe(TRACK_VOLUME_MIN_DB);
    expect(clampTrackVolumeDb(12)).toBe(TRACK_VOLUME_MAX_DB);
    expect(trackVolumeDbToLinear(-120)).toBeCloseTo(
      1e-5,
      12,
    );
    expect(trackVolumeDbToLinear(12)).toBeCloseTo(
      TRACK_VOLUME_MAX_LINEAR,
      12,
    );
    expect(linearTrackVolumeToDb(0)).toBe(TRACK_VOLUME_MIN_DB);
    expect(linearTrackVolumeToDb(TRACK_VOLUME_MAX_LINEAR * 2)).toBe(
      TRACK_VOLUME_MAX_DB,
    );
  });
});

describe("formatTrackVolumeDb", () => {
  it("keeps the exact volume when a fader is let go where it started", () => {
    expect(faderDb(0.85)).toBe(-1.4);
    expect(volumeFromFader(-1.4, 0.85)).toBe(0.85);
    expect(volumeFromFader(TRACK_VOLUME_MIN_DB, 0)).toBe(0);
    expect(volumeFromFader(-1.3, 0.85)).toBeCloseTo(trackVolumeDbToLinear(-1.3), 12);
    expect(volumeFromFader(-1.5, 0.85)).toBeCloseTo(trackVolumeDbToLinear(-1.5), 12);
  });

  it("formats zero, boost, and attenuation consistently", () => {
    expect(formatTrackVolumeDb(0)).toBe("0.0 dB");
    expect(formatTrackVolumeDb(6)).toBe("+6.0 dB");
    expect(formatTrackVolumeDb(-100)).toBe("−100.0 dB");
    expect(formatTrackVolumeDb(-6.0206)).toBe("−6.0 dB");
  });

  it("formats clamped values at the supported endpoints", () => {
    expect(formatTrackVolumeDb(12)).toBe("+6.0 dB");
    expect(formatTrackVolumeDb(-120)).toBe("−100.0 dB");
  });
});
