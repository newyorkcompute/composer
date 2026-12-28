import * as Tone from "tone";
import { DRUM_SAMPLE_RATE, renderDrum } from "./drum-sounds";
import type { TrackSample } from "@composer/song";
import type { NoteDestination } from "./note-player";
import { sampleSound } from "./sample-sounds";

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
  private readonly sounding = new Map<AudioBufferSourceNode, GainNode>();

  constructor(
    private readonly destination: NoteDestination,
    /** Each takes the place of the drum on its key. */
    private readonly samples: readonly TrackSample[] = [],
  ) {}

  hit(pitch: number, time: number, velocity: number): void {
    // During an export, Tone's current context is still the live one.
    const { context } = this.destination;
    const sample = this.samples.find((other) => other.pitch === pitch);
    const sound = sample ? sampleSound(sample, context.sampleRate) : drumBuffer(pitch);
    if (!sound) return;
    const source = context.createBufferSource();
    source.buffer = sound;
    const level = context.createGain();
    level.gain.value = velocity;
    source.connect(level);
    Tone.connect(level, this.destination);
    this.sounding.set(source, level);
    source.onended = () => {
      this.sounding.delete(source);
      level.disconnect();
    };
    source.start(time);
  }

  /** Silence every hit, including any scheduled just ahead. */
  stop(): void {
    const now = this.destination.context.currentTime;
    for (const [source, { gain }] of this.sounding) {
      gain.setValueAtTime(gain.value, now);
      gain.linearRampToValueAtTime(0, now + STOP_FADE_SECONDS);
      source.stop(now + STOP_FADE_SECONDS);
    }
  }
}
