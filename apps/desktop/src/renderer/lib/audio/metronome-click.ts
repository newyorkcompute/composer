import * as Tone from "tone";
import { renderOffline } from "./render-offline";

const CLICK_ENVELOPE = {
  attack: 0.001,
  decay: 0.04,
  sustain: 0,
  release: 0.01,
};

const CLICK_GAIN = 0.35;
/** A 64th note at 120 BPM. The sound has faded by itself well before. */
const CLICK_SECONDS = 0.03125;
const RENDERED_CLICK_SECONDS = 0.1;

let output: Tone.Gain | null = null;
let accentVoice: Tone.Synth | null = null;
let pulseVoice: Tone.Synth | null = null;

/** Connect the click to live playback. Bounces render their own graph, so never include it. */
export function prepareMetronomeClickBus(destination: Tone.ToneAudioNode): void {
  if (output) return;

  output = new Tone.Gain(CLICK_GAIN).connect(destination);
  accentVoice = createVoice(true).connect(output);
  pulseVoice = createVoice(false).connect(output);
}

function createVoice(accent: boolean): Tone.Synth {
  return new Tone.Synth({
    oscillator: { type: accent ? "square" : "triangle" },
    envelope: CLICK_ENVELOPE,
    volume: accent ? 0 : -9,
  });
}

function strike(voice: Tone.Synth, time: number, accent: boolean): void {
  voice.triggerAttackRelease(accent ? "A5" : "E5", CLICK_SECONDS, time, accent ? 1 : 0.7);
}

export function triggerMetronomeClick(time: number, accent: boolean): void {
  const voice = accent ? accentVoice : pulseVoice;
  if (voice) strike(voice, time, accent);
}

/** The same click as a recording, for an engine that can't play it itself. */
export async function renderMetronomeClick(accent: boolean, sampleRate: number): Promise<Float32Array> {
  const rendered = await renderOffline(
    async () => {
      const gain = new Tone.Gain(CLICK_GAIN).toDestination();
      strike(createVoice(accent).connect(gain), 0, accent);
    },
    RENDERED_CLICK_SECONDS,
    1,
    sampleRate,
  );
  return rendered.getChannelData(0);
}

export function disposeMetronomeClickBus(): void {
  accentVoice?.dispose();
  pulseVoice?.dispose();
  output?.dispose();
  accentVoice = null;
  pulseVoice = null;
  output = null;
}
