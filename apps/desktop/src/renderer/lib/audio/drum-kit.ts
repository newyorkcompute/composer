import * as Tone from "tone";
import { DRUM_SAMPLE_RATE, renderDrum } from "./drum-sounds";

/** Fade applied when a sounding hit is cut by stopping playback. */
const STOP_FADE_SECONDS = 0.01;

const drumBuffers = new Map<number, AudioBuffer>();

function drumBuffer(pitch: number): AudioBuffer {
  const existing = drumBuffers.get(pitch);
  if (existing) return existing;
  const samples = renderDrum(pitch);
  const buffer = new AudioBuffer({ length: samples.length, sampleRate: DRUM_SAMPLE_RATE });
  buffer.copyToChannel(samples, 0);
  drumBuffers.set(pitch, buffer);
  return buffer;
}

/** The drum kit for one track, in live playback and in export. Hits overlap and ring out. */
export class DrumKit {
  private readonly sounding = new Set<Tone.ToneBufferSource>();

  constructor(private readonly destination: Tone.ToneAudioNode) {}

  hit(pitch: number, time: number, velocity: number): void {
    const source = new Tone.ToneBufferSource({
      // During an export, Tone's current context is still the live one.
      context: this.destination.context,
      url: drumBuffer(pitch),
      fadeOut: STOP_FADE_SECONDS,
      onended: () => this.sounding.delete(source),
    }).connect(this.destination);
    this.sounding.add(source);
    source.start(time, 0, undefined, velocity);
  }

  /** Silence every hit, including any scheduled just ahead. */
  stop(): void {
    for (const source of this.sounding) source.stop();
  }
}
