export const TRACK_VOLUME_MIN_DB = -100;
export const TRACK_VOLUME_MAX_DB = 6;
export const TRACK_VOLUME_DB_STEP = 0.1;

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

/** Where a fader stands. It moves in steps, and a volume such as the default 0.85 lies between two. */
export function faderDb(volume: number): number {
  return Number(linearTrackVolumeToDb(volume).toFixed(1));
}

/** The volume after a fader is let go. Where it started, it keeps the exact volume. */
export function volumeFromFader(decibels: number, current: number): number {
  const isUnmoved = Math.abs(decibels - faderDb(current)) < TRACK_VOLUME_DB_STEP / 2;
  return isUnmoved ? current : trackVolumeDbToLinear(decibels);
}

/** A volume without its unit, for narrow readouts. */
export function formatTrackVolumeValue(decibels: number): string {
  return formatLevelValue(clampTrackVolumeDb(decibels));
}

/** A measured level, which can be past what a fader reaches. */
export function formatLevelValue(decibels: number): string {
  const rounded = Math.abs(decibels) < 0.05 ? 0 : decibels;
  const sign = rounded > 0 ? "+" : rounded < 0 ? "−" : "";
  return `${sign}${Math.abs(rounded).toFixed(1)}`;
}

export function formatTrackVolumeDb(decibels: number): string {
  return `${formatTrackVolumeValue(decibels)} dB`;
}
