import * as Tone from "tone";
import { DRUM_SAMPLE_RATE, renderDrum } from "./drum-sounds";
import type { TrackSample } from "@composer/song";
import type { DrumKitId } from "@composer/song/instruments";
import { CUT_SECONDS, FADE_TIME_CONSTANTS, type NoteDestination } from "./note-player";
import { RECORDED_DRUMS_LEVEL, recordedHit, recordedKit } from "./recorded-drums";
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

type Sound = {
  buffer: AudioBuffer;
  level: number;
  /** The part of the buffer to play. All of it by default. */
  region?: readonly [offsetSeconds: number, durationSeconds: number];
  isHiHat?: boolean;
};

type SoundingHit = { time: number; fade: GainNode; isHiHat: boolean };

/** The drum kit for one track, in live playback and in export. Hits overlap and ring out. */
export class DrumKit {
  private readonly sounding = new Map<AudioBufferSourceNode, SoundingHit>();
  /** How many hits each key has played. */
  private readonly played = new Map<number, number>();

  constructor(
    private readonly kit: DrumKitId,
    private readonly destination: NoteDestination,
    /** Each takes the place of the drum on its key. */
    private readonly samples: readonly TrackSample[] = [],
  ) {}

  hit(pitch: number, time: number, velocity: number): void {
    // During an export, Tone's current context is still the live one.
    const { context } = this.destination;
    const sound = this.soundOf(pitch, velocity);
    if (!sound) return;
    const isHiHat = sound.isHiHat ?? false;
    if (isHiHat) this.closeHiHat(time);
    const source = context.createBufferSource();
    source.buffer = sound.buffer;
    const fade = context.createGain();
    fade.gain.value = velocity * sound.level;
    source.connect(fade);
    Tone.connect(fade, this.destination);
    this.sounding.set(source, { time, fade, isHiHat });
    source.onended = () => {
      this.sounding.delete(source);
      fade.disconnect();
    };
    source.start(time, ...(sound.region ?? []));
  }

  /** Silence every hit, including any scheduled just ahead. */
  stop(): void {
    const now = this.destination.context.currentTime;
    for (const [source, { fade }] of this.sounding) {
      fade.gain.setValueAtTime(fade.gain.value, now);
      fade.gain.linearRampToValueAtTime(0, now + STOP_FADE_SECONDS);
      source.stop(now + STOP_FADE_SECONDS);
    }
  }

  /** Null until its recording is loaded. */
  private soundOf(pitch: number, velocity: number): Sound | null {
    const sample = this.samples.find((other) => other.pitch === pitch);
    if (sample) {
      const buffer = sampleSound(sample, this.destination.context.sampleRate);
      return buffer ? { buffer, level: 1 } : null;
    }
    if (this.kit === "drum-kit") return { buffer: drumBuffer(pitch), level: 1 };
    const hit = recordedHit(this.kit, pitch, velocity);
    const buffer = recordedKit(hit.kit);
    if (!buffer) return null;
    const turn = this.played.get(pitch) ?? 0;
    this.played.set(pitch, turn + 1);
    return {
      buffer,
      level: RECORDED_DRUMS_LEVEL,
      region: [hit.takeSeconds[turn % hit.takeSeconds.length]!, hit.durationSeconds],
      isHiHat: hit.isHiHat,
    };
  }

  /** Cuts off a hi-hat that still rings, as the native engine does. */
  private closeHiHat(time: number): void {
    for (const [source, hit] of this.sounding) {
      if (!hit.isHiHat || hit.time > time) continue;
      hit.isHiHat = false;
      hit.fade.gain.setTargetAtTime(0, time, CUT_SECONDS);
      source.stop(time + CUT_SECONDS * FADE_TIME_CONSTANTS);
    }
  }
}
