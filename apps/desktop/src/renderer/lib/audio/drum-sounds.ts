/** Every drum is rendered at this rate, so playback and export use identical samples. */
export const DRUM_SAMPLE_RATE = 44100;

const FADE_OUT_SECONDS = 0.01;

/** The sample `seconds` after the hit, before it is levelled. */
type Wave = (seconds: number) => number;

const decay = (seconds: number, timeConstant: number) => Math.exp(-seconds / timeConstant);

/** White noise that comes out the same on every render. */
function createNoise(seed: number): Wave {
  let state = seed;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state / 2 ** 31;
  };
}

/** Second-order filter, from the Audio EQ Cookbook. */
function createFilter(
  type: "highpass" | "bandpass",
  frequency: number,
  q: number,
): (input: number) => number {
  const omega = (2 * Math.PI * frequency) / DRUM_SAMPLE_RATE;
  const cos = Math.cos(omega);
  const alpha = Math.sin(omega) / (2 * q);
  const [b0, b1, b2] =
    type === "highpass" ? [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2] : [alpha, 0, -alpha];
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  return (x) => {
    const y = (b0 * x + b1 * x1 + b2 * x2 + 2 * cos * y1 - (1 - alpha) * y2) / (1 + alpha);
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    return y;
  };
}

/** A sine that drops from `frequency + drop` to `frequency`, like a struck drum skin. */
function skin(frequency: number, drop: number, dropTime: number): Wave {
  return (t) =>
    Math.sin(2 * Math.PI * (frequency * t + drop * dropTime * (1 - decay(t, dropTime))));
}

function render(seconds: number, peak: number, wave: Wave): Float32Array<ArrayBuffer> {
  const samples = Float32Array.from({ length: Math.round(seconds * DRUM_SAMPLE_RATE) }, (_, index) => {
    const t = index / DRUM_SAMPLE_RATE;
    return wave(t) * Math.min(1, (seconds - t) / FADE_OUT_SECONDS);
  });
  const loudest = samples.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);
  return samples.map((sample) => (sample * peak) / loudest);
}

function kick(): Float32Array<ArrayBuffer> {
  const body = skin(48, 190, 0.022);
  const noise = createNoise(1);
  return render(0.45, 0.95, (t) => {
    const click = noise(t) * decay(t, 0.002) * 0.25;
    return Math.tanh(1.5 * body(t) * decay(t, 0.1)) + click;
  });
}

function snare(): Float32Array<ArrayBuffer> {
  const low = skin(185, 120, 0.01);
  const high = skin(330, 150, 0.008);
  const noise = createNoise(2);
  const wires = createFilter("bandpass", 4500, 0.5);
  return render(0.35, 0.85, (t) => {
    const body = low(t) * decay(t, 0.055) + 0.5 * high(t) * decay(t, 0.03);
    return body * 0.7 + wires(noise(t)) * decay(t, 0.07);
  });
}

function clap(): Float32Array<ArrayBuffer> {
  const handTimes = [0, 0.011, 0.022];
  const roomTime = 0.032;
  const noise = createNoise(3);
  const body = createFilter("bandpass", 1300, 1.2);
  const air = createFilter("highpass", 500, 0.7);
  return render(0.4, 0.8, (t) => {
    const latestHand = handTimes.findLast((time) => t >= time) ?? 0;
    const level = t < roomTime ? decay(t - latestHand, 0.004) : 0.8 * decay(t - roomTime, 0.06);
    return air(body(noise(t))) * level;
  });
}

function hat(seconds: number, decayTime: number): Float32Array<ArrayBuffer> {
  // Square waves at unrelated pitches ring like metal.
  const partials = [2050, 3042, 3694, 5225, 5400, 8000];
  const noise = createNoise(4);
  const lowCut = createFilter("highpass", 7000, 0.8);
  const steeperLowCut = createFilter("highpass", 7000, 0.8);
  return render(seconds, 0.5, (t) => {
    const metal = partials.reduce((sum, partial) => sum + ((t * partial) % 1 < 0.5 ? 1 : -1), 0);
    return steeperLowCut(lowCut(metal / partials.length + noise(t) * 0.5)) * decay(t, decayTime);
  });
}

function tom(pitch: number): Float32Array<ArrayBuffer> {
  const frequency = 440 * 2 ** ((pitch - 69) / 12);
  const body = skin(frequency, frequency, 0.03);
  return render(0.45, 0.85, (t) => body(t) * decay(t, 0.11));
}

type Drum = { name: string; render: () => Float32Array<ArrayBuffer> };

const KICK: Drum = { name: "Kick", render: kick };
const SNARE: Drum = { name: "Snare", render: snare };
const CLAP: Drum = { name: "Clap", render: clap };
const CLOSED_HAT: Drum = { name: "Hat", render: () => hat(0.12, 0.025) };
const OPEN_HAT: Drum = { name: "Open hat", render: () => hat(0.6, 0.16) };

/** Pitches follow General MIDI. */
const DRUMS: ReadonlyMap<number, Drum> = new Map([
  [35, KICK],
  [36, KICK],
  [38, SNARE],
  [39, CLAP],
  [40, SNARE],
  [42, CLOSED_HAT],
  [44, CLOSED_HAT],
  [46, OPEN_HAT],
]);

/** Samples for one hit. A pitch without a drum of its own is a tom tuned to it. */
export function renderDrum(pitch: number): Float32Array<ArrayBuffer> {
  return DRUMS.get(pitch)?.render() ?? tom(pitch);
}

/** Null for the toms, which differ only in pitch. */
export function drumName(pitch: number): string | null {
  return DRUMS.get(pitch)?.name ?? null;
}
