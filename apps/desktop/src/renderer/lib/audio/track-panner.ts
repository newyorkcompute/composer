import * as Tone from "tone";

/** Odd, so that the center, where the curve has its corner, is one of the points. */
const CURVE_POINTS = 2049;

/**
 * The browser pans stereo louder than mono: 3 dB at the center, 6 dB at the sides.
 * This gain takes that back, so a sound that is the same on both sides is as loud as
 * it would be from a mono file.
 */
export function stereoPanGain(pan: number): number {
  return 0.5 / Math.cos((Math.PI / 4) * (1 - Math.abs(pan)));
}

/**
 * Pans a track and keeps its two sides apart. Tone.Panner mixes them into one by default.
 * Everything is panned as stereo, or a mono clip would change level whenever a stereo
 * clip or an effect's tail joins it on the track.
 */
export class TrackPanner {
  readonly input: Tone.Panner;
  readonly output: Tone.Gain;
  /** Moves the panner and its gain together, so automation needs only this. */
  readonly pan: Tone.Signal;
  private readonly gainCurve = new Tone.WaveShaper(stereoPanGain, CURVE_POINTS);

  constructor(pan: number) {
    this.input = new Tone.Panner({ channelCount: 2 });
    this.output = new Tone.Gain(0);
    this.pan = new Tone.Signal(pan);
    this.input.connect(this.output);
    this.pan.connect(this.input.pan);
    this.pan.connect(this.gainCurve);
    this.gainCurve.connect(this.output.gain);
  }

  dispose(): void {
    this.pan.dispose();
    this.gainCurve.dispose();
    this.input.dispose();
    this.output.dispose();
  }
}
