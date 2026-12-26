import { DRUM, SONG_STEPS, type Note, type Song, type TrackId } from "./song";

/** An eighth note at 120 BPM. */
const STEP_SECONDS = 0.25;
const LOOK_AHEAD_SECONDS = 0.25;
const SCHEDULE_EVERY_MS = 60;

const LOUDNESS = { guitar: 0.2, bass: 0.34, chords: 0.06 };

/** Plays the demo song in a loop with a few simple oscillators. */
export class DemoPlayer {
  private context: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private output: GainNode | null = null;
  private timer: number | undefined;
  private frame = 0;

  /** `getSong` is read again for every step, so an edit is heard while the song plays. */
  play(getSong: () => Song, onPosition: (fraction: number) => void) {
    this.stop();
    const context = (this.context ??= new AudioContext());
    this.noise ??= makeNoise(context);
    void context.resume();

    const output = context.createGain();
    output.gain.value = 0.7;
    output.connect(context.destination);
    this.output = output;

    const startedAt = context.currentTime + 0.08;
    let nextStep = 0;
    const schedule = () => {
      const until = (context.currentTime + LOOK_AHEAD_SECONDS - startedAt) / STEP_SECONDS;
      for (; nextStep < until; nextStep += 1) {
        const step = nextStep % SONG_STEPS;
        for (const [track, clips] of Object.entries(getSong()) as [TrackId, Song[TrackId]][]) {
          for (const note of clips.flatMap((clip) => clip.notes)) {
            if (note.start < step || note.start >= step + 1) continue;
            const when = startedAt + (nextStep + note.start - step) * STEP_SECONDS;
            this.sound(context, output, track, note, when);
          }
        }
      }
    };
    schedule();
    this.timer = window.setInterval(schedule, SCHEDULE_EVERY_MS);

    const move = () => {
      const step = Math.max(0, (context.currentTime - startedAt) / STEP_SECONDS) % SONG_STEPS;
      onPosition(step / SONG_STEPS);
      this.frame = requestAnimationFrame(move);
    };
    move();
  }

  stop() {
    window.clearInterval(this.timer);
    cancelAnimationFrame(this.frame);
    this.output?.disconnect();
    this.output = null;
  }

  /** Stops and gives the audio device back. */
  close() {
    this.stop();
    void this.context?.close();
    this.context = null;
  }

  private sound(context: AudioContext, output: GainNode, track: TrackId, note: Note, when: number) {
    const level = context.createGain();
    level.connect(output);
    if (track !== "drums") playPitch(context, level, track, note, when);
    else if (note.pitch === DRUM.kick) playKick(context, level, when);
    else playNoise(context, level, this.noise, note.pitch === DRUM.hat, when);
  }
}

function makeNoise(context: AudioContext): AudioBuffer {
  const buffer = context.createBuffer(1, context.sampleRate * 0.3, context.sampleRate);
  buffer.getChannelData(0).forEach((_, index, samples) => {
    samples[index] = Math.random() * 2 - 1;
  });
  return buffer;
}

function playPitch(
  context: AudioContext,
  level: GainNode,
  track: keyof typeof LOUDNESS,
  note: Note,
  when: number,
) {
  const oscillator = context.createOscillator();
  oscillator.type = track === "chords" ? "sawtooth" : "triangle";
  oscillator.frequency.value = 440 * 2 ** ((note.pitch - 69) / 12);
  const softener = context.createBiquadFilter();
  softener.type = "lowpass";
  softener.frequency.value = track === "chords" ? 1300 : 8000;
  oscillator.connect(softener).connect(level);

  const loudness = LOUDNESS[track];
  const end = when + (track === "guitar" ? 0.7 : note.length * STEP_SECONDS);
  level.gain.setValueAtTime(0.0001, when);
  level.gain.linearRampToValueAtTime(loudness, when + 0.012);
  if (track === "guitar") {
    level.gain.exponentialRampToValueAtTime(0.001, end);
  } else {
    level.gain.setValueAtTime(loudness, end - 0.05);
    level.gain.linearRampToValueAtTime(0.0001, end);
  }
  oscillator.start(when);
  oscillator.stop(end + 0.02);
}

function playKick(context: AudioContext, level: GainNode, when: number) {
  const oscillator = context.createOscillator();
  oscillator.connect(level);
  oscillator.frequency.setValueAtTime(150, when);
  oscillator.frequency.exponentialRampToValueAtTime(45, when + 0.12);
  level.gain.setValueAtTime(0.8, when);
  level.gain.exponentialRampToValueAtTime(0.001, when + 0.28);
  oscillator.start(when);
  oscillator.stop(when + 0.3);
}

function playNoise(
  context: AudioContext,
  level: GainNode,
  noise: AudioBuffer | null,
  isHat: boolean,
  when: number,
) {
  const source = context.createBufferSource();
  source.buffer = noise;
  const filter = context.createBiquadFilter();
  filter.type = isHat ? "highpass" : "bandpass";
  filter.frequency.value = isHat ? 7500 : 1900;
  source.connect(filter).connect(level);
  const seconds = isHat ? 0.05 : 0.17;
  level.gain.setValueAtTime(isHat ? 0.12 : 0.5, when);
  level.gain.exponentialRampToValueAtTime(0.001, when + seconds);
  source.start(when);
  source.stop(when + seconds);
}
