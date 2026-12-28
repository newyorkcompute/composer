import type { TrackSample } from "@composer/song";
import { pianoLayers, pianoRegion } from "./piano-samples";
import { sampleSound } from "./sample-sounds";
import type { PatchOscillator, SynthPatch } from "./synth-patches";

/** One of Tone's contexts, or the browser's own. */
export type VoiceContext = Pick<
  BaseAudioContext,
  "currentTime" | "sampleRate" | "createBiquadFilter" | "createBufferSource" | "createGain" | "createOscillator"
>;
type VoiceSource = OscillatorNode | AudioBufferSourceNode;

/** One sounding note, before the fade that ends it. */
export type NoteVoice = {
  output: AudioNode;
  sources: readonly VoiceSource[];
  /** How long the sound takes to die away once let go, as a time constant. */
  releaseSeconds: number;
};

const MIDDLE_C_HZ = 261.63;
/** How far the filter follows the keyboard: 0 not at all, 1 exactly. */
const FILTER_KEY_TRACKING = 0.5;
/** Octaves the filter closes between the hardest and the softest touch. */
const SOFT_TOUCH_OCTAVES = 1.8;
const MAX_FILTER_HZ = 18_000;

/** Balances the recordings with the synths. */
export const PIANO_LEVEL = 2.2;
const PIANO_DAMPER_SECONDS = 0.1;
/** The top strings of a piano have no dampers and ring on. */
const FIRST_UNDAMPED_PITCH = 90;
const PIANO_UNDAMPED_SECONDS = 0.6;

/** How long a key takes to die away once let go, as a time constant. */
export const pianoReleaseSeconds = (pitch: number) =>
  pitch >= FIRST_UNDAMPED_PITCH ? PIANO_UNDAMPED_SECONDS : PIANO_DAMPER_SECONDS;

/** An exponential fall gets within 5% of its target after three time constants. */
const timeConstant = (seconds: number) => seconds / 3;

function createGain(context: VoiceContext, value: number): GainNode {
  const gain = context.createGain();
  gain.gain.value = value;
  return gain;
}

/** Null until the piano recordings are loaded. */
export function startPianoVoice(
  context: VoiceContext,
  pitch: number,
  time: number,
  velocity: number,
): NoteVoice | null {
  const layers = pianoLayers();
  if (!layers) return null;
  const region = pianoRegion(pitch, velocity);
  const source = context.createBufferSource();
  source.buffer = layers[region.layer]!;
  source.playbackRate.value = region.playbackRate;
  const output = createGain(context, PIANO_LEVEL * velocity);
  source.connect(output);
  source.start(time, region.offsetSeconds, region.durationSeconds);
  return {
    output,
    sources: [source],
    releaseSeconds: pianoReleaseSeconds(pitch),
  };
}

/** How long a sample takes to die away once its key is let go, as a time constant. */
export const SAMPLE_RELEASE_SECONDS = 0.05;

/** The key that a sample was recorded at plays it as it is. Others play it faster or slower. */
export const samplePlaybackRate = (sample: TrackSample, pitch: number) =>
  2 ** ((pitch - sample.pitch) / 12);

/** Null until the sample is loaded. */
export function startSampleVoice(
  context: VoiceContext,
  sample: TrackSample,
  pitch: number,
  time: number,
  velocity: number,
): NoteVoice | null {
  const sound = sampleSound(sample, context.sampleRate);
  if (!sound) return null;
  const source = context.createBufferSource();
  source.buffer = sound;
  source.playbackRate.value = samplePlaybackRate(sample, pitch);
  const output = createGain(context, velocity);
  source.connect(output);
  source.start(time);
  return { output, sources: [source], releaseSeconds: SAMPLE_RELEASE_SECONDS };
}

export function startSynthVoice(
  context: VoiceContext,
  patch: SynthPatch,
  pitch: number,
  time: number,
  velocity: number,
): NoteVoice {
  const frequency = 440 * 2 ** ((pitch - 69) / 12);
  const mix = createGain(context, 1);
  const oscillators = patch.oscillators.map((oscillator) =>
    startOscillator(context, oscillator, frequency, time, velocity, mix),
  );
  const sources: VoiceSource[] = [...oscillators];

  if (patch.vibrato) {
    const vibrato = context.createOscillator();
    vibrato.frequency.value = patch.vibrato.rate;
    const depth = createGain(context, patch.vibrato.cents);
    vibrato.connect(depth);
    for (const oscillator of oscillators) depth.connect(oscillator.detune);
    vibrato.start(time);
    sources.push(vibrato);
  }

  let tone: AudioNode = mix;
  if (patch.filter) tone = filterTone(context, patch.filter, tone, frequency, time, velocity);
  if (patch.formants) tone = shapeVowel(context, patch.formants, tone);

  const { attack, decay, sustain, release } = patch.envelope;
  const output = createGain(context, 0);
  const peak = patch.level * velocity;
  output.gain.setValueAtTime(0, time);
  output.gain.linearRampToValueAtTime(peak, time + attack);
  output.gain.setTargetAtTime(peak * sustain, time + attack, timeConstant(decay));
  tone.connect(output);

  return { output, sources, releaseSeconds: timeConstant(release) };
}

function startOscillator(
  context: VoiceContext,
  { wave, level, ratio = 1, cents = 0, strike }: PatchOscillator,
  noteFrequency: number,
  time: number,
  velocity: number,
  destination: AudioNode,
): OscillatorNode {
  const oscillator = context.createOscillator();
  oscillator.type = wave;
  oscillator.frequency.value = noteFrequency * ratio;
  oscillator.detune.value = cents;
  const mixed = createLevel(context, level, destination);
  if (strike !== undefined) {
    mixed.gain.setValueAtTime(level * velocity, time);
    mixed.gain.setTargetAtTime(0, time, timeConstant(strike));
  }
  oscillator.connect(mixed);
  oscillator.start(time);
  return oscillator;
}

function createLevel(context: VoiceContext, level: number, destination: AudioNode): GainNode {
  const gain = createGain(context, level);
  gain.connect(destination);
  return gain;
}

function filterTone(
  context: VoiceContext,
  { cutoff, q, sweep, decay }: NonNullable<SynthPatch["filter"]>,
  input: AudioNode,
  noteFrequency: number,
  time: number,
  velocity: number,
): AudioNode {
  const filter = context.createBiquadFilter();
  filter.type = "lowpass";
  filter.Q.value = q;
  const keyTracking = (noteFrequency / MIDDLE_C_HZ) ** FILTER_KEY_TRACKING;
  const touch = 2 ** (-SOFT_TOUCH_OCTAVES * (1 - velocity));
  const settled = Math.min(MAX_FILTER_HZ, cutoff * keyTracking * touch);
  filter.frequency.setValueAtTime(Math.min(MAX_FILTER_HZ, settled * 2 ** sweep), time);
  filter.frequency.setTargetAtTime(settled, time, timeConstant(decay));
  input.connect(filter);
  return filter;
}

function shapeVowel(
  context: VoiceContext,
  formants: NonNullable<SynthPatch["formants"]>,
  input: AudioNode,
): AudioNode {
  const vowel = createGain(context, 1);
  for (const { frequency, q, level } of formants) {
    const resonance = context.createBiquadFilter();
    resonance.type = "bandpass";
    resonance.frequency.value = frequency;
    resonance.Q.value = q;
    input.connect(resonance);
    resonance.connect(createLevel(context, level, vowel));
  }
  return vowel;
}
