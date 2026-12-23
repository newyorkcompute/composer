import * as Tone from "tone";
import { liveAudioContext } from "./live-audio-context";
import { LOOKAHEAD_SECONDS } from "./lookahead-limiter";
import limiterWorkletUrl from "./master-limiter.worklet?worker&url";

/** Where live playback comes together: the mix at master volume, then the limiter. */
export class PlaybackMaster {
  readonly mix = new Tone.Volume(0);
  /** Feeds the limiter. The click joins here, so it stays in time with the delayed mix. */
  readonly limiterInput = new Tone.Gain(1).toDestination();
  /** Settles once the limiter is in place. Playback goes on without one if it can't load. */
  readonly ready: Promise<void>;
  private limiter: ReturnType<Tone.BaseContext["createAudioWorkletNode"]> | null = null;
  private disposed = false;

  constructor() {
    this.mix.connect(this.limiterInput);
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

  /** How long the limiter holds the mix back. */
  get latencySeconds(): number {
    return this.limiter ? LOOKAHEAD_SECONDS : 0;
  }

  dispose(): void {
    this.disposed = true;
    this.mix.dispose();
    this.limiterInput.dispose();
    this.limiter?.disconnect();
  }
}
