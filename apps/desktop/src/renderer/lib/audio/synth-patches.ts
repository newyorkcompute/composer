import type { InstrumentId } from "@composer/song/instruments";

/** One oscillator of a voice. */
export type PatchOscillator = {
  wave: OscillatorType;
  level: number;
  /** Multiple of the note's frequency. Default 1. */
  ratio?: number;
  cents?: number;
  /** Fades out over this many seconds, and stands out more the harder the note is hit. */
  strike?: number;
};

/** A synth sound. Times are in seconds, and playing softer darkens the sound. */
export type SynthPatch = {
  level: number;
  oscillators: readonly PatchOscillator[];
  envelope: { attack: number; decay: number; sustain: number; release: number };
  /** Lowpass that opens by `sweep` octaves at the start of each note, then settles. */
  filter?: { cutoff: number; q: number; sweep: number; decay: number };
  /** Vowel resonances the oscillators pass through. */
  formants?: readonly { frequency: number; q: number; level: number }[];
  vibrato?: { rate: number; cents: number };
};

export type SynthInstrumentId = Exclude<InstrumentId, "drum-kit" | "piano">;

/** Levels keep each sound about as loud as the one it replaced, so that saved mixes hold. */
export const SYNTH_PATCHES: Record<SynthInstrumentId, SynthPatch> = {
  "sub-bass": {
    level: 0.63,
    oscillators: [
      { wave: "sine", level: 0.8 },
      { wave: "sawtooth", level: 0.5 },
    ],
    filter: { cutoff: 700, q: 1, sweep: 1.8, decay: 0.12 },
    envelope: { attack: 0.004, decay: 0.3, sustain: 0.75, release: 0.08 },
  },
  "reese-bass": {
    level: 0.8,
    oscillators: [
      { wave: "sawtooth", level: 0.4, cents: -14 },
      { wave: "sawtooth", level: 0.4, cents: 13 },
      { wave: "sine", level: 0.5 },
    ],
    filter: { cutoff: 1600, q: 1.5, sweep: 0.8, decay: 0.4 },
    envelope: { attack: 0.01, decay: 0.3, sustain: 0.85, release: 0.15 },
  },
  "pluck-bass": {
    level: 0.6,
    oscillators: [
      { wave: "sawtooth", level: 0.5 },
      { wave: "triangle", level: 0.7 },
    ],
    filter: { cutoff: 550, q: 2, sweep: 2.8, decay: 0.16 },
    envelope: { attack: 0.002, decay: 0.7, sustain: 0.1, release: 0.08 },
  },
  "electric-piano": {
    level: 1.03,
    oscillators: [
      { wave: "sine", level: 0.8 },
      { wave: "sine", level: 0.4, ratio: 2, strike: 2 },
      { wave: "sine", level: 0.24, ratio: 3, strike: 1.2 },
      { wave: "sine", level: 0.12, ratio: 4, strike: 0.8 },
      // The metal ping of the hammer on the tine.
      { wave: "sine", level: 0.14, ratio: 7.1, strike: 0.25 },
      { wave: "sine", level: 0.08, ratio: 14.2, strike: 0.12 },
    ],
    envelope: { attack: 0.002, decay: 3, sustain: 0, release: 0.2 },
  },
  "warm-pad": {
    level: 1.24,
    oscillators: [
      { wave: "sawtooth", level: 0.3, cents: -13 },
      { wave: "sawtooth", level: 0.3, cents: -4 },
      { wave: "sawtooth", level: 0.3, cents: 5 },
      { wave: "sawtooth", level: 0.3, cents: 12 },
      { wave: "triangle", level: 0.3, ratio: 0.5 },
    ],
    filter: { cutoff: 1300, q: 0.6, sweep: 0.5, decay: 1.2 },
    envelope: { attack: 0.12, decay: 1, sustain: 0.85, release: 0.6 },
  },
  "choir-pad": {
    level: 4.4,
    oscillators: [
      { wave: "sawtooth", level: 0.4, cents: -9 },
      { wave: "sawtooth", level: 0.4 },
      { wave: "sawtooth", level: 0.4, cents: 10 },
    ],
    formants: [
      { frequency: 650, q: 5, level: 1 },
      { frequency: 1080, q: 7, level: 0.6 },
      { frequency: 2650, q: 9, level: 0.25 },
      { frequency: 300, q: 1, level: 0.35 },
    ],
    vibrato: { rate: 5, cents: 9 },
    envelope: { attack: 0.16, decay: 1, sustain: 0.9, release: 0.7 },
  },
  "square-lead": {
    level: 0.94,
    oscillators: [
      { wave: "square", level: 0.5, cents: -4 },
      { wave: "square", level: 0.5, cents: 4 },
    ],
    filter: { cutoff: 2200, q: 1, sweep: 1.2, decay: 0.25 },
    envelope: { attack: 0.005, decay: 0.2, sustain: 0.75, release: 0.1 },
  },
  "saw-lead": {
    level: 1.06,
    oscillators: [
      { wave: "sawtooth", level: 0.4, cents: -10 },
      { wave: "sawtooth", level: 0.4 },
      { wave: "sawtooth", level: 0.4, cents: 11 },
    ],
    filter: { cutoff: 3000, q: 1, sweep: 1.2, decay: 0.3 },
    envelope: { attack: 0.004, decay: 0.2, sustain: 0.8, release: 0.1 },
  },
  pluck: {
    level: 0.5,
    oscillators: [
      { wave: "sawtooth", level: 0.5 },
      { wave: "triangle", level: 0.5, cents: 3 },
    ],
    filter: { cutoff: 500, q: 0.8, sweep: 3, decay: 0.18 },
    envelope: { attack: 0.001, decay: 0.7, sustain: 0, release: 0.12 },
  },
  "basic-synth": {
    level: 0.75,
    oscillators: [
      { wave: "triangle", level: 0.7 },
      { wave: "sawtooth", level: 0.25, cents: 5 },
    ],
    filter: { cutoff: 1800, q: 0.7, sweep: 1, decay: 0.3 },
    envelope: { attack: 0.005, decay: 0.3, sustain: 0.6, release: 0.2 },
  },
  "arp-pluck": {
    level: 0.84,
    oscillators: [
      { wave: "square", level: 0.4 },
      { wave: "sawtooth", level: 0.4, cents: 7 },
    ],
    filter: { cutoff: 700, q: 3, sweep: 2.5, decay: 0.12 },
    envelope: { attack: 0.002, decay: 0.35, sustain: 0.15, release: 0.12 },
  },
};
