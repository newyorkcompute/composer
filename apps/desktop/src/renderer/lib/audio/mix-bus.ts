import type * as Tone from "tone";
import type { SharedEffect } from "@composer/song";
import type { TrackInserts } from "@composer/song/track-inserts";
import { getAutomationLane, type TrackAutomation } from "@composer/song/track-automation";
import { BusFader } from "./bus-fader";
import { HoldBack } from "./hold-back";
import type { AutomationWindow } from "./insert-automation";
import { TrackInsertChain, type TrackInsertChainOptions } from "./track-insert-chain";

type BusSound = { inserts: TrackInserts; volume: number };

/** A muted effect keeps its bus, so its tail is still there when it comes back. */
export function sharedEffectSound({ id, inserts, mute, volume }: SharedEffect) {
  return { id, inserts, volume: mute ? 0 : volume };
}

/** Where several tracks come together, in a group or a shared effect: its devices, then its fader. */
export class MixBus {
  readonly insertChain: TrackInsertChain;
  private readonly fader: BusFader;
  /** Between here and the whole mix. */
  readonly holdBack = new HoldBack();

  constructor(
    { inserts, volume }: BusSound,
    secondsPerBeat: number,
    destination: Tone.ToneAudioNode,
    options: TrackInsertChainOptions = {},
  ) {
    this.insertChain = new TrackInsertChain(inserts, secondsPerBeat, options);
    this.fader = new BusFader(volume);
    this.insertChain.output.connect(this.output);
    this.output.connect(this.holdBack.input);
    this.holdBack.output.connect(destination);
  }

  get output(): Tone.Gain {
    return this.fader.node;
  }

  sync({ inserts, volume }: BusSound, secondsPerBeat: number): void {
    this.insertChain.sync(inserts, secondsPerBeat);
    this.fader.setVolume(volume);
  }

  automate(automation: TrackAutomation, window: AutomationWindow): void {
    this.fader.automate(getAutomationLane(automation, "track.volume"), window);
    this.insertChain.automate(automation, window);
  }

  stopAutomation(): void {
    this.fader.stopAutomation();
    this.insertChain.stopAutomation();
  }

  dispose(): void {
    this.insertChain.dispose();
    this.fader.dispose();
    this.holdBack.dispose();
  }
}
