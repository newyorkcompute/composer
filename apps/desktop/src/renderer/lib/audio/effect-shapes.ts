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
