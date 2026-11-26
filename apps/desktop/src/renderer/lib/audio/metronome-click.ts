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

function ensureClickBus(): { accent: Tone.Synth; pulse: Tone.Synth } {
  if (output && accentVoice && pulseVoice) {
    return { accent: accentVoice, pulse: pulseVoice };
  }

  output = new Tone.Gain(0.35);
  // Live monitor only. Bounce renders a separate mix master, and this bus never connects to it.
  output.toDestination();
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
  return { accent: accentVoice, pulse: pulseVoice };
}

export function prepareMetronomeClickBus(): void {
  ensureClickBus();
}

export function triggerMetronomeClick(time: number, accent: boolean): void {
  const voices = ensureClickBus();
  const voice = accent ? voices.accent : voices.pulse;
  voice.triggerAttackRelease(accent ? "A5" : "E5", "64n", time, accent ? 1 : 0.7);
}

export function disposeMetronomeClickBus(): void {
  accentVoice?.dispose();
  pulseVoice?.dispose();
  output?.dispose();
  accentVoice = null;
  pulseVoice = null;
  output = null;
}
