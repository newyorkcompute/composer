import { integratedLoudness, peakLevel } from "@composer/listen/loudness";
import { limitChannels } from "./lookahead-limiter";
import { BAND_COUNT, bandAt, hearSound, type HeardSound } from "./plugin-sound";

/** What loudness is measured at. */
export const MIX_SAMPLE_RATE = 48_000;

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
  const bass = bandAt(BASS_BELOW_HZ);
  const treble = bandAt(TREBLE_FROM_HZ);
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

/** Some moments of a song, as rendered before the master limiter. */
export interface RenderedMoments<Moment = Sides> {
  song: Moment[];
  /** The same moments of channels on their own. */
  channels: Moment[][];
}

/** The song is measured as the limiter lets it through, but with the peaks that the limiter got. */
function measureSong(sides: Sides): MixSound {
  const peakDb = inDb(peakLevel(sides) ** 2);
  limitChannels(sides, MIX_SAMPLE_RATE);
  const { levels, heard } = measureMix(sides);
  return { heard, levels: levels && { ...levels, peakDb } };
}

export function measureMoments({ song, channels }: RenderedMoments): RenderedMoments<MixSound> {
  return {
    song: song.map(measureSong),
    channels: channels.map((moments) => moments.map(measureMix)),
  };
}
