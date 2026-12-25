import * as Tone from "tone";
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
  readonly volume = new Tone.Volume(0);
  /** The click skips the devices, but waits as long as devices hold the mix back. */
  readonly clickInput = new Tone.Delay(0, MAX_CLICK_DELAY_SECONDS);
  private readonly limiterInput = new Tone.Gain(1).toDestination();
  private readonly analyser = new Tone.Analyser({ type: "fft", size: 2048, smoothing: 0 });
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
    this.insertChain.output.connect(this.volume);
    this.volume.connect(this.limiterInput);
    this.volume.connect(this.analyser);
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

  syncInserts(inserts: TrackInserts, secondsPerBeat: number): void {
    this.insertChain.sync(inserts, secondsPerBeat);
  }

  /** The mix as it is right now, without the click. */
  readSpectrum(): Float32Array {
    return this.analyser.getValue() as Float32Array;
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
    this.volume.dispose();
    this.analyser.dispose();
    this.clickInput.dispose();
    this.limiterInput.dispose();
    this.limiter?.disconnect();
  }
}
