import * as Tone from "tone";
import type { Sends } from "@composer/song";
import { rampParam } from "./insert-nodes";
import type { MixBus } from "./mix-bus";

/** The first half of a send slider stays quiet, so small amounts are easy to set. */
function sendGain(amount: number): number {
  return amount ** 1.5;
}

/** What a track or a group plays into the shared effects, on top of its own sound. */
export class ChannelSends {
  private readonly sends = new Map<string, { gain: Tone.Gain; amount: number }>();

  /** `source` comes after the fader, so the effect gets louder and softer with it. */
  constructor(private readonly source: Tone.ToneAudioNode) {}

  /** Sends to an effect that is gone end. */
  sync(sends: Sends = {}, effects: ReadonlyMap<string, MixBus>): void {
    for (const [effectId, { gain }] of this.sends) {
      if (effects.has(effectId) && sends[effectId] !== undefined) continue;
      this.source.disconnect(gain);
      gain.dispose();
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
    gain.connect(effect.insertChain.input);
    this.sends.set(effectId, { gain, amount });
  }

  dispose(): void {
    for (const { gain } of this.sends.values()) gain.dispose();
    this.sends.clear();
  }
}
