export const TRACK_VOLUME_MIN_DB = -100;
export const TRACK_VOLUME_MAX_DB = 6;
export const TRACK_VOLUME_DB_STEP = 0.1;

export const TRACK_VOLUME_MIN_LINEAR = 10 ** (TRACK_VOLUME_MIN_DB / 20);
export const TRACK_VOLUME_MAX_LINEAR = 10 ** (TRACK_VOLUME_MAX_DB / 20);

export function clampTrackVolumeDb(decibels: number): number {
  return Math.min(
    TRACK_VOLUME_MAX_DB,
    Math.max(TRACK_VOLUME_MIN_DB, decibels),
  );
}

export function trackVolumeDbToLinear(decibels: number): number {
  return 10 ** (clampTrackVolumeDb(decibels) / 20);
}

export function linearTrackVolumeToDb(linearGain: number): number {
  if (linearGain <= 0) return TRACK_VOLUME_MIN_DB;
  return clampTrackVolumeDb(20 * Math.log10(linearGain));
}

/** The level without its unit, for narrow readouts. */
export function formatTrackVolumeValue(decibels: number): string {
  const clamped = clampTrackVolumeDb(decibels);
  const rounded = Math.abs(clamped) < 0.05 ? 0 : clamped;
  const sign = rounded > 0 ? "+" : rounded < 0 ? "−" : "";
  return `${sign}${Math.abs(rounded).toFixed(1)}`;
}

export function formatTrackVolumeDb(decibels: number): string {
  return `${formatTrackVolumeValue(decibels)} dB`;
}
