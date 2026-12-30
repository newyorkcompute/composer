import type { TrackInsertOf } from "@composer/song/track-inserts";

/**
 * How loud a level leaves the compressor, in dB. The knee starts at the threshold, as in the
 * browser's compressor. The make-up gain that the browser adds is left out, so the line
 * below the threshold stays put.
 */
export function compressorOutputDb(
  { thresholdDb, ratio, kneeDb }: TrackInsertOf<"compressor">,
  inputDb: number,
): number {
  const over = inputDb - thresholdDb;
  if (over <= 0) return inputDb;
  const slope = 1 / ratio - 1;
  return over < kneeDb
    ? inputDb + (slope * over * over) / (2 * kneeDb)
    : inputDb + slope * (over - kneeDb / 2);
}

/** How loud a level leaves the limiter, in dB. */
export const limitedDb = ({ gainDb, ceilingDb }: TrackInsertOf<"limiter">, inputDb: number) =>
  Math.min(ceilingDb, inputDb + gainDb);

/** How loud a row of levels leaves the gate, in dB. As in effects.cpp. */
export function gatedDb(
  { thresholdDb, releaseSeconds, floorDb }: TrackInsertOf<"gate">,
  inputsDb: readonly number[],
  stepSeconds: number,
): number[] {
  const floor = floorDb > -60 ? 10 ** (floorDb / 20) : 0;
  const fade = Math.exp((-3 * stepSeconds) / releaseSeconds);
  let open = 0;
  return inputsDb.map((db) => {
    open = db >= thresholdDb ? 1 : open * fade;
    return db + 20 * Math.log10(floor + (1 - floor) * open + 1e-6);
  });
}

/** How much the de-esser turns a frequency down at most, in dB. As in effects.cpp. */
export function deessedDb({ frequencyHz, rangeDb }: TrackInsertOf<"deesser">, hz: number): number {
  const half = 10 ** (-rangeDb / 40);
  const place = (hz / (frequencyHz * Math.SQRT1_2)) ** 2;
  // A shelf: how loud it is far above and far below its middle, where neither side rings.
  const size = (high: number, low: number) => (low - high * place) ** 2 + 2 * half * place;
  return 10 * Math.log10((half ** 2 * size(half, 1)) / size(1, half));
}

/** Both sides of a mix, from 0 to 1. Halfway, each is a little louder than half. */
export const wetMix = (wet: number) => ({
  dry: Math.cos((wet * Math.PI) / 2),
  wet: Math.sin((wet * Math.PI) / 2),
});

/** How loud each repeat of a delay is, until they are too quiet to see. */
export function delayEchoes(
  { timeBeats, feedback, wet }: TrackInsertOf<"delay">,
  withinBeats: number,
): { beat: number; level: number }[] {
  const echoes: { beat: number; level: number }[] = [];
  let level = wetMix(wet).wet;
  for (let beat = timeBeats; beat <= withinBeats && level > 0.001; beat += timeBeats) {
    echoes.push({ beat, level });
    level *= feedback;
  }
  return echoes;
}

/** How loud a reverb's tail still is. It falls the way Tone's Reverb makes it, but for the last tenth. */
export function reverbTailLevel(
  { decaySeconds, preDelaySeconds, wet }: TrackInsertOf<"reverb">,
  atSeconds: number,
): number {
  if (atSeconds < preDelaySeconds) return 0;
  const timeConstant = Math.log(decaySeconds + 1) / Math.log(200);
  return wetMix(wet).wet * Math.exp((preDelaySeconds - atSeconds) / timeConstant);
}

/** How loud a sound at this level stays, whatever the drive. */
const USUAL_LEVEL = 0.35;
const DISTORTION_LEVEL = 0.24;
const SATURATOR_LEVEL = 0.7;

const mixed = (amount: number, dryLevel: number, wetLevel: number) => {
  const { dry, wet } = wetMix(amount);
  return dry * dryLevel + wet * wetLevel;
};

/** What the distortion makes of a level between -1 and 1, before its tone filter. As in effects.cpp. */
export function distortedLevel(
  { driveDb, wet }: TrackInsertOf<"distortion">,
  level: number,
): number {
  const gain = 10 ** (driveDb / 20);
  const clip = (x: number) => x / (1 + x ** 4) ** 0.25;
  return mixed(wet, level, (clip(gain * level) * DISTORTION_LEVEL) / clip(gain * USUAL_LEVEL));
}

/** What the saturator makes of a level between -1 and 1. As in effects.cpp. */
export function saturatedLevel(
  { driveDb, warmth, wet }: TrackInsertOf<"saturator">,
  level: number,
): number {
  const gain = 10 ** (driveDb / 20);
  const offset = warmth * 0.8;
  const bend = (x: number) => Math.tanh(gain * x + offset) - Math.tanh(offset);
  const makeUp = SATURATOR_LEVEL / (bend(USUAL_LEVEL) - bend(-USUAL_LEVEL));
  return mixed(wet, level, bend(level) * makeUp);
}

/** The flanger's delay at a place in its sweep, from its shortest at 0 to its longest at 1. */
export const flangerDelaySeconds = ({ depth }: TrackInsertOf<"flanger">, place: number) =>
  0.0005 + depth * 0.007 * place;

/** How loud a frequency is, in dB, when it meets a copy of itself that is behind by an angle. */
function gainWithCopyDb({ feedback, wet }: { feedback: number; wet: number }, angle: number): number {
  const mix = wetMix(wet);
  const copy = mix.wet * Math.sqrt(1 - feedback ** 2);
  // The copy is e^-ja / (1 - feedback * e^-ja).
  const size = 1 - 2 * feedback * Math.cos(angle) + feedback ** 2;
  const real = mix.dry + (copy * (Math.cos(angle) - feedback)) / size;
  const imaginary = (copy * -Math.sin(angle)) / size;
  return 10 * Math.log10(real ** 2 + imaginary ** 2 + 1e-6);
}

/** How loud the flanger leaves a frequency, in dB, at one moment in its sweep. */
export const flangerGainDb = (insert: TrackInsertOf<"flanger">, delaySeconds: number, hz: number) =>
  gainWithCopyDb(insert, 2 * Math.PI * hz * delaySeconds);

/** The phaser's middle notch at a place in its sweep, from its lowest at -1 to its highest at 1. */
export const phaserNotchHz = ({ depth }: TrackInsertOf<"phaser">, place: number) =>
  800 * 2 ** (2 * depth * place);

/** How loud the phaser leaves a frequency, in dB, at one moment in its sweep. */
export const phaserGainDb = (insert: TrackInsertOf<"phaser">, notchHz: number, hz: number) =>
  // Each of its six stages turns the phase by up to half a cycle.
  gainWithCopyDb(insert, 6 * 2 * Math.atan(hz / notchHz));

/** What the bitcrusher makes of a level between -1 and 1. The held level is from a moment before. */
export function crushedLevel(
  { bits, wet }: TrackInsertOf<"bitcrusher">,
  level: number,
  heldLevel: number,
): number {
  const steps = 2 ** (bits - 1);
  return mixed(wet, level, Math.round(heldLevel * steps) / steps);
}

/** How loud the tremolo leaves the sound. The right side can be up to half a cycle ahead. */
export function tremoloLevel(
  { rateHz, depth, spread }: TrackInsertOf<"tremolo">,
  seconds: number,
  side: "left" | "right",
): number {
  const ahead = side === "right" ? spread / 2 : 0;
  return 1 - depth / 2 + (depth / 2) * Math.sin(2 * Math.PI * (rateHz * seconds + ahead));
}
