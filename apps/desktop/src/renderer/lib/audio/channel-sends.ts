import * as Tone from "tone";
import type { Sends } from "@composer/song";
import { HoldBack } from "./hold-back";
import { rampParam } from "./insert-nodes";
import type { MixBus } from "./mix-bus";

/** The first half of a send slider stays quiet, so small amounts are easy to set. */
export function sendGain(amount: number): number {
  return amount ** 1.5;
}

/** What a track or a group plays into the shared effects, on top of its own sound. */
export class ChannelSends {
  private readonly sends = new Map<string, { gain: Tone.Gain; holdBack: HoldBack; amount: number }>();

  /** How long each send waits, to be in time with the others that play into its effect. */
  private waitSecondsTo: (effectId: string) => number = () => 0;

  /** `source` comes after the fader, so the effect gets louder and softer with it. */
  constructor(private readonly source: Tone.ToneAudioNode) {}

  /** Sends to an effect that is gone end. */
  sync(sends: Sends = {}, effects: ReadonlyMap<string, MixBus>): void {
    for (const [effectId, { gain, holdBack }] of this.sends) {
      if (effects.has(effectId) && sends[effectId] !== undefined) continue;
      this.source.disconnect(gain);
      gain.dispose();
      holdBack.dispose();
      this.sends.delete(effectId);
    }
    for (const [effectId, amount] of Object.entries(sends)) {
      const effect = effects.get(effectId);
      if (effect) this.set(effectId, amount, effect);
    }
  }

  set(effectId: string, amount: number, effect: MixBus): void {
    const send = this.sends.get(effectId);
    if (send) {
      if (send.amount !== amount) rampParam(send.gain.gain, sendGain(amount));
      send.amount = amount;
      return;
    }
    const gain = new Tone.Gain(sendGain(amount));
    this.source.connect(gain);
    const holdBack = new HoldBack();
    holdBack.set(this.waitSecondsTo(effectId));
    gain.connect(holdBack.input);
    holdBack.output.connect(effect.insertChain.input);
    this.sends.set(effectId, { gain, holdBack, amount });
  }

  lineUp(waitSecondsTo: (effectId: string) => number): void {
    this.waitSecondsTo = waitSecondsTo;
    for (const [effectId, { holdBack }] of this.sends) holdBack.set(waitSecondsTo(effectId));
  }

  dispose(): void {
    for (const { gain, holdBack } of this.sends.values()) {
      gain.dispose();
      holdBack.dispose();
    }
    this.sends.clear();
  }
}
