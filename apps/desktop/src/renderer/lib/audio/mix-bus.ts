import * as Tone from "tone";
import type { SharedEffect } from "@composer/song";
import type { TrackInserts } from "@composer/song/track-inserts";
import { HoldBack } from "./hold-back";
import { rampParam } from "./insert-nodes";
import { TrackInsertChain, type TrackInsertChainOptions } from "./track-insert-chain";

type BusSound = { inserts: TrackInserts; volume: number };

/** A muted effect keeps its bus, so its tail is still there when it comes back. */
export function sharedEffectSound({ id, inserts, mute, volume }: SharedEffect) {
  return { id, inserts, volume: mute ? 0 : volume };
}

/** Where several tracks come together, in a group or a shared effect: its devices, then its fader. */
export class MixBus {
  readonly insertChain: TrackInsertChain;
  readonly output: Tone.Gain;
  /** Between here and the whole mix. */
  readonly holdBack = new HoldBack();

  constructor(
    { inserts, volume }: BusSound,
    secondsPerBeat: number,
    destination: Tone.ToneAudioNode,
    options: TrackInsertChainOptions = {},
  ) {
    this.insertChain = new TrackInsertChain(inserts, secondsPerBeat, options);
    this.output = new Tone.Gain(volume);
    this.insertChain.output.connect(this.output);
    this.output.connect(this.holdBack.input);
    this.holdBack.output.connect(destination);
  }

  sync({ inserts, volume }: BusSound, secondsPerBeat: number): void {
    this.insertChain.sync(inserts, secondsPerBeat);
    if (this.output.gain.value !== volume) rampParam(this.output.gain, volume);
  }

  dispose(): void {
    this.insertChain.dispose();
    this.output.dispose();
    this.holdBack.dispose();
  }
}
