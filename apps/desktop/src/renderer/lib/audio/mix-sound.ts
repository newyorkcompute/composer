import { integratedLoudness, peakLevel } from "@composer/listen/loudness";
import { limitChannels } from "./lookahead-limiter";
import { BAND_COUNT, bandFrom, hasChanged, hearSound, type HeardSound } from "./plugin-sound";

/** What loudness is measured at. */
export const MIX_SAMPLE_RATE = 48_000;

/** A smaller change of a level is hard to hear. */
const LEAST_SHIFT_DB = 1;
const BURIED_DB = 30;

const BASS_BELOW_HZ = 250;
const TREBLE_FROM_HZ = 4000;
/** Low enough to count as nothing. */
const LOWEST_DB = -90;
const MOST_BALANCE_DB = 60;

/** Measured levels, in words and units that a chat model can work with. */
export interface MixLevels {
  /** As loud as it seems to the ear, in LUFS. */
  loudnessDb: number;
  peakDb: number;
  bassDb: number;
  midsDb: number;
  trebleDb: number;
  /** How much louder the right side is than the left. */
  balanceDb: number;
  /** From 0, the same on both sides, to 1, nothing in common. */
  width: number;
}

export interface MixSound {
  /** Null for silence. */
  levels: MixLevels | null;
  heard: HeardSound;
}

export type Sides = readonly [Float32Array, Float32Array];

const rounded = (value: number, digits = 1) => Number(value.toFixed(digits));
const inDb = (power: number) => rounded(Math.max(LOWEST_DB, 10 * Math.log10(Math.max(power, 1e-20))));

/** The level of everything between two of the bands, over the whole sound. */
function rangeDb({ bands }: HeardSound, from: number, to: number): number {
  let power = 0;
  bands.forEach((db, index) => {
    const band = index % BAND_COUNT;
    if (band >= from && band < to) power += 10 ** (db / 10);
  });
  return inDb(power / (bands.length / (2 * BAND_COUNT)));
}

function stereoOf([left, right]: Sides): Pick<MixLevels, "balanceDb" | "width"> {
  let [leftPower, rightPower, shared] = [1e-12, 1e-12, 0];
  left.forEach((sample, index) => {
    const other = right[index]!;
    leftPower += sample * sample;
    rightPower += other * other;
    shared += sample * other;
  });
  const balance = 10 * Math.log10(rightPower / leftPower);
  // A side that is silent has nothing to differ from.
  const isOneSided = Math.abs(balance) > MOST_BALANCE_DB;
  const alike = isOneSided ? 1 : shared / Math.sqrt(leftPower * rightPower);
  return {
    balanceDb: rounded(Math.min(MOST_BALANCE_DB, Math.max(-MOST_BALANCE_DB, balance))),
    width: rounded(Math.min(1, Math.max(0, 1 - alike)), 2),
  };
}

/** Expects audio at {@link MIX_SAMPLE_RATE}. */
export function measureMix(sides: Sides): MixSound {
  const heard = hearSound(sides, MIX_SAMPLE_RATE);
  const loudness = integratedLoudness(sides);
  if (loudness === null) return { levels: null, heard };
  const bass = bandFrom(BASS_BELOW_HZ);
  const treble = bandFrom(TREBLE_FROM_HZ);
  return {
    heard,
    levels: {
      loudnessDb: rounded(loudness),
      peakDb: inDb(peakLevel(sides) ** 2),
      bassDb: rangeDb(heard, 0, bass),
      midsDb: rangeDb(heard, bass, treble),
      trebleDb: rangeDb(heard, treble, BAND_COUNT),
      ...stereoOf(sides),
    },
  };
}

const RANGES = ["bassDb", "midsDb", "trebleDb"] as const;

/** Whether a range is so quiet next to the others that nobody notices when it is turned up or down. */
export const isBuried = (levels: MixLevels, range: (typeof RANGES)[number]) =>
  levels[range] < Math.max(...RANGES.map((other) => levels[other])) - BURIED_DB;

/**
 * Whether someone could hear a change of the mix. A shift of one range is easily lost among all the
 * bands, and what only moves to the other side has the same middle and sides as before, so the
 * levels count too. For `again`, see {@link hasChanged}.
 */
export function hasMixChanged(before: MixSound, again: MixSound, after: MixSound): boolean {
  if (hasChanged(before.heard, again.heard, after.heard)) return true;
  const [old, repeated, now] = [before.levels, again.levels, after.levels];
  if (!old || !repeated || !now) return false;
  const ranges = RANGES.filter((range) => !isBuried(repeated, range) || !isBuried(now, range));
  return (["loudnessDb", "balanceDb", ...ranges] as const).some(
    (level) =>
      Math.abs(now[level] - repeated[level]) >=
      Math.max(LEAST_SHIFT_DB, 1.5 * Math.abs(repeated[level] - old[level])),
  );
}

/** Where a part of a render starts and ends, in frames. */
export interface FrameRange {
  from: number;
  to: number;
}

/** Renders of one length, and the moments to measure in each, which can have several parts. */
export interface RenderedMix {
  /** As rendered before the master limiter. */
  song: Sides;
  /** Channels on their own. */
  channels: Sides[];
  moments: FrameRange[][];
}

/** One for each moment. */
export interface MeasuredMix {
  song: MixSound[];
  channels: MixSound[][];
}

function cut([left, right]: Sides, moment: readonly FrameRange[]): Sides {
  const cutSide = (side: Float32Array) => {
    const parts = moment.map(({ from, to }) => side.subarray(from, to));
    const joined = new Float32Array(parts.reduce((sum, { length }) => sum + length, 0));
    let at = 0;
    for (const part of parts) {
      joined.set(part, at);
      at += part.length;
    }
    return joined;
  };
  return [cutSide(left), cutSide(right)];
}

/**
 * The song is measured as the limiter lets it through, but with the peaks that the limiter got.
 * Its limiter runs through everything, since it can still be turned down from just before a moment.
 * Changes `song`.
 */
export function measureMoments({ song, channels, moments }: RenderedMix): MeasuredMix {
  const peaks = moments.map((moment) => inDb(peakLevel(cut(song, moment)) ** 2));
  limitChannels(song, MIX_SAMPLE_RATE);
  return {
    song: moments.map((moment, index) => {
      const { levels, heard } = measureMix(cut(song, moment));
      return { heard, levels: levels && { ...levels, peakDb: peaks[index]! } };
    }),
    channels: channels.map((sides) => moments.map((moment) => measureMix(cut(sides, moment)))),
  };
}
