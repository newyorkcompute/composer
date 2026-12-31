import * as Tone from "tone";
import { getAutomationLane, type TrackAutomation } from "@composer/song/track-automation";
import { BusFader } from "./bus-fader";
import type { AutomationWindow } from "./insert-automation";
import { liveAudioContext } from "./live-audio-context";
import { LOOKAHEAD_SECONDS } from "./lookahead-limiter";
import limiterWorkletUrl from "./master-limiter.worklet?worker&url";
import type { TrackInserts } from "@composer/song/track-inserts";
import { TrackInsertChain, type TrackInsertChainOptions } from "./track-insert-chain";

/** Far more than the devices of a song add up to. */
const MAX_CLICK_DELAY_SECONDS = 1;

/** Where live playback comes together: the mix's devices, the master volume, then the limiter. */
export class PlaybackMaster {
  readonly insertChain: TrackInsertChain;
  private readonly fader = new BusFader(1);
  /** The click skips the devices, but waits as long as devices hold the mix back. */
  readonly clickInput = new Tone.Delay(0, MAX_CLICK_DELAY_SECONDS);
  private readonly limiterInput = new Tone.Gain(1).toDestination();
  /** Settles once the limiter is in place. Playback goes on without one if it can't load. */
  readonly ready: Promise<void>;
  private limiter: ReturnType<Tone.BaseContext["createAudioWorkletNode"]> | null = null;
  private deviceLatencySeconds = 0;
  private disposed = false;

  constructor(
    inserts: TrackInserts,
    secondsPerBeat: number,
    options: TrackInsertChainOptions = {},
  ) {
    this.insertChain = new TrackInsertChain(inserts, secondsPerBeat, options);
    this.insertChain.output.connect(this.fader.node);
    this.fader.node.connect(this.limiterInput);
    this.clickInput.connect(this.limiterInput);
    this.ready = this.insertLimiter().catch((error: unknown) => {
      console.warn("Master limiter unavailable", error);
    });
  }

  private async insertLimiter(): Promise<void> {
    const context = Tone.getContext();
    // Tone's own loader goes through a blob: URL, which the app's CSP blocks.
    await liveAudioContext().audioWorklet.addModule(limiterWorkletUrl);
    if (this.disposed) return;

    this.limiter = context.createAudioWorkletNode("master-limiter", {
      channelCount: 2,
      channelCountMode: "explicit",
      outputChannelCount: [2],
    });
    Tone.connect(this.limiter, Tone.getDestination());
    this.limiterInput.disconnect();
    this.limiterInput.connect(this.limiter);
  }

  /** The mix after its fader, before the limiter and without the click. */
  get output(): Tone.ToneAudioNode {
    return this.fader.node;
  }

  setVolume(volume: number): void {
    this.fader.setVolume(volume);
  }

  automate(automation: TrackAutomation, window: AutomationWindow): void {
    this.fader.automate(getAutomationLane(automation, "master.volume"), window);
    this.insertChain.automate(automation, window);
  }

  stopAutomation(): void {
    this.fader.stopAutomation();
    this.insertChain.stopAutomation();
  }

  syncInserts(inserts: TrackInserts, secondsPerBeat: number): void {
    this.insertChain.sync(inserts, secondsPerBeat);
  }

  /** How long devices anywhere in the song and the limiter hold the mix back. */
  get latencySeconds(): number {
    return this.deviceLatencySeconds + (this.limiter ? LOOKAHEAD_SECONDS : 0);
  }

  setDeviceLatency(seconds: number): void {
    this.deviceLatencySeconds = seconds;
    this.clickInput.delayTime.value = Math.min(seconds, MAX_CLICK_DELAY_SECONDS);
  }

  dispose(): void {
    this.disposed = true;
    this.insertChain.dispose();
    this.fader.dispose();
    this.clickInput.dispose();
    this.limiterInput.dispose();
    this.limiter?.disconnect();
  }
}
