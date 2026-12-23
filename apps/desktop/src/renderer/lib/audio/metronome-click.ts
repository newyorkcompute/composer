import * as Tone from "tone";

const CLICK_ENVELOPE = {
  attack: 0.001,
  decay: 0.04,
  sustain: 0,
  release: 0.01,
};

let output: Tone.Gain | null = null;
let accentVoice: Tone.Synth | null = null;
let pulseVoice: Tone.Synth | null = null;

/** Connect the click to live playback. Bounces render their own graph, so never include it. */
export function prepareMetronomeClickBus(destination: Tone.ToneAudioNode): void {
  if (output) return;

  output = new Tone.Gain(0.35).connect(destination);
  accentVoice = new Tone.Synth({
    oscillator: { type: "square" },
    envelope: CLICK_ENVELOPE,
  }).connect(output);
  pulseVoice = new Tone.Synth({
    oscillator: { type: "triangle" },
    envelope: CLICK_ENVELOPE,
  }).connect(output);
  accentVoice.volume.value = 0;
  pulseVoice.volume.value = -9;
}

export function triggerMetronomeClick(time: number, accent: boolean): void {
  const voice = accent ? accentVoice : pulseVoice;
  voice?.triggerAttackRelease(accent ? "A5" : "E5", "64n", time, accent ? 1 : 0.7);
}

export function disposeMetronomeClickBus(): void {
  accentVoice?.dispose();
  pulseVoice?.dispose();
  output?.dispose();
  accentVoice = null;
  pulseVoice = null;
  output = null;
}
