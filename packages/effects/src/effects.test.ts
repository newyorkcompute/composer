import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  BLOCK_FRAMES,
  EFFECT_TYPES,
  effectLatencyFrames,
  EffectVoices,
  type EffectType,
  type EffectVoice,
} from "./effect-voices";
import { SOURCE_SECTION, sourceFingerprint } from "./source-fingerprint";

const RATE = 48_000;
const SECOND = 375 * BLOCK_FRAMES;

const module = new WebAssembly.Module(readFileSync(path.join(import.meta.dirname, "effects.wasm")));

type Sides = [Float32Array, Float32Array];
type Signal = (index: number) => number;

const sine =
  (hz: number, level = 0.35): Signal =>
  (index) =>
    level * Math.sin((2 * Math.PI * hz * index) / RATE);
const click: Signal = (index) => (index === 0 ? 1 : 0);

/** A steady hiss, the same every time. */
function noise(): Signal {
  let seed = 1;
  return () => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed / 1_073_741_823.5 - 1;
  };
}

function run(
  voice: EffectVoice,
  settings: number[],
  signal: Signal,
  frames = SECOND,
  rightSignal = signal,
): Sides {
  const output: Sides = [new Float32Array(frames), new Float32Array(frames)];
  for (let from = 0; from < frames; from += BLOCK_FRAMES) {
    const block = (side: Signal) =>
      Float32Array.from({ length: BLOCK_FRAMES }, (_, index) => side(from + index));
    const left = block(signal);
    voice.process(
      settings,
      [left, rightSignal === signal ? left : block(rightSignal)],
      output.map((side) => side.subarray(from, from + BLOCK_FRAMES)),
    );
  }
  return output;
}

const render = (type: EffectType, settings: number[], signal: Signal, frames = SECOND) =>
  run(new EffectVoices(module).start(type, RATE), settings, signal, frames);

/** How strong one frequency is, once the effect has settled. */
function levelAt(samples: Float32Array, hz: number): number {
  const settled = samples.subarray(SECOND / 5);
  let real = 0;
  let imaginary = 0;
  settled.forEach((sample, index) => {
    const angle = (2 * Math.PI * hz * index) / RATE;
    // The Hann window keeps strong frequencies from leaking into the one that is measured.
    const weight = sample * (1 - Math.cos((2 * Math.PI * index) / settled.length));
    real += weight * Math.cos(angle);
    imaginary += weight * Math.sin(angle);
  });
  return (2 * Math.hypot(real, imaginary)) / settled.length;
}

const loudness = (samples: Float32Array) =>
  Math.sqrt(samples.reduce((sum, sample) => sum + sample ** 2, 0) / samples.length);

const inDb = (ratio: number) => 20 * Math.log10(ratio);

it("was built from the current source", () => {
  const [section] = WebAssembly.Module.customSections(module, SOURCE_SECTION);
  // If this fails, run `npx nx run effects:build-wasm`.
  expect(new TextDecoder().decode(section)).toBe(sourceFingerprint());
});

describe("distortion", () => {
  const settings = (drive: number, tone = 16_000, wet = 1) => [drive, tone, wet];

  it("adds odd overtones, and more of them with more drive", () => {
    const third = (drive: number) => {
      const [left] = render("distortion", settings(drive), sine(200));
      return levelAt(left, 600) / levelAt(left, 200);
    };
    expect(third(0)).toBeLessThan(0.01);
    expect(third(12)).toBeGreaterThan(0.1);
    // A square wave's third overtone is a third as strong.
    expect(third(40)).toBeCloseTo(1 / 3, 1);
  });

  it("stays about as loud whatever the drive", () => {
    const levels = [0, 12, 24, 48].map((drive) =>
      loudness(render("distortion", settings(drive), sine(200))[0]),
    );
    expect(inDb(Math.max(...levels) / Math.min(...levels))).toBeLessThan(3.5);
  });

  it("does not fold high overtones back into the sound", () => {
    // The 9th overtone of 5 kHz is at 45 kHz, which would come back at 3 kHz.
    const [left] = render("distortion", settings(24), sine(5000));
    expect(inDb(levelAt(left, 3000) / levelAt(left, 5000))).toBeLessThan(-60);
  });

  it("darkens with the tone", () => {
    const [bright] = render("distortion", settings(24, 16_000), sine(1000));
    const [dark] = render("distortion", settings(24, 500), sine(1000));
    expect(levelAt(dark, 3000)).toBeLessThan(levelAt(bright, 3000) / 4);
  });

  it("leaves the sound as it is at no amount", () => {
    for (const hz of [50, 1000, 15_000]) {
      const [left] = render("distortion", settings(24, 5000, 0), sine(hz));
      expect(levelAt(left, hz)).toBeCloseTo(0.35, 3);
    }
  });
});

describe("saturator", () => {
  it("adds even overtones with warmth", () => {
    const second = (warmth: number) =>
      levelAt(render("saturator", [9, warmth, 1], sine(200))[0], 400);
    expect(second(0)).toBeLessThan(0.0001);
    expect(second(0.5)).toBeGreaterThan(0.005);
  });

  it("does not push the sound off center", () => {
    const [left] = render("saturator", [18, 1, 1], sine(200));
    const settled = left.subarray(SECOND / 2);
    const middle = settled.reduce((sum, sample) => sum + sample, 0) / settled.length;
    expect(Math.abs(middle)).toBeLessThan(0.005);
  });
});

/** Where the loudest echo of a click is, in seconds. */
function echoSeconds(side: Float32Array): number {
  let loudest = 0;
  side.forEach((sample, index) => {
    if (Math.abs(sample) > Math.abs(side[loudest]!)) loudest = index;
  });
  return loudest / RATE;
}

describe("chorus and flanger", () => {
  it("delay the sound by 12 ms in a chorus and next to nothing in a flanger", () => {
    const [chorus] = render("chorus", [1, 0, 1], click, 4096);
    expect(echoSeconds(chorus)).toBeCloseTo(0.012, 4);
    const [flanger] = render("flanger", [1, 0, 0, 1], click, 4096);
    expect(echoSeconds(flanger)).toBeCloseTo(0.0005, 4);
  });

  it("sweep, with the right side a quarter of a cycle ahead", () => {
    const delayAt = (turns: number) => {
      const voice = new EffectVoices(module).start("chorus", RATE);
      voice.moveTo(turns);
      return run(voice, [0.1, 1, 1], click, 4096).map(echoSeconds);
    };
    const [left, right] = delayAt(0.25);
    expect(left).toBeCloseTo(0.02, 3);
    expect(right).toBeCloseTo(0.012, 3);
    expect(delayAt(0.75)[0]).toBeCloseTo(0.004, 3);
  });

  it("cut notches into a flat sound", () => {
    // Half a millisecond later, a tone at 1 kHz is upside down.
    const [left] = render("flanger", [0.05, 0, 0, 0.5], sine(1000));
    const [open] = render("flanger", [0.05, 0, 0, 0.5], sine(2000));
    expect(levelAt(left, 1000)).toBeLessThan(levelAt(open, 2000) / 100);
  });

  it("feed back without getting much louder, and die away", () => {
    const hiss = noise();
    const voice = new EffectVoices(module).start("flanger", RATE);
    const [loud] = run(voice, [0.25, 0.7, 0.9, 1], hiss);
    const change = inDb(loudness(loud) / Math.sqrt(1 / 3));
    expect(change).toBeLessThan(1);
    // Each round takes a little off the highest frequencies.
    expect(change).toBeGreaterThan(-3);
    const [after] = run(voice, [0.25, 0.7, 0.9, 1], () => 0, 2 * SECOND);
    expect(Math.max(...after.subarray(SECOND).map(Math.abs))).toBeLessThan(0.0001);
    expect(after.at(-1)).toBe(0);
  });

  it("recover from a broken sample", () => {
    const voice = new EffectVoices(module).start("flanger", RATE);
    run(voice, [0.25, 0.7, 0.9, 1], () => NaN, BLOCK_FRAMES);
    const [left] = run(voice, [0.25, 0.7, 0.9, 1], sine(200));
    expect(left.every(Number.isFinite)).toBe(true);
    expect(loudness(left)).toBeGreaterThan(0.01);
  });
});

describe("tremolo", () => {
  const levels = (settings: number[], turns = 0) => {
    const voice = new EffectVoices(module).start("tremolo", RATE);
    voice.moveTo(turns);
    return run(voice, settings, () => 1);
  };

  it("goes from full level down by its depth, at its rate", () => {
    const [left, right] = levels([4, 0.6, 0]);
    expect(Math.max(...left)).toBeCloseTo(1, 3);
    expect(Math.min(...left)).toBeCloseTo(0.4, 3);
    expect(right).toEqual(left);
    const loudest = left.indexOf(Math.max(...left.subarray(0, SECOND / 4)));
    expect(loudest / RATE).toBeCloseTo(1 / 16, 2);
  });

  it("moves from side to side at full spread", () => {
    const [left, right] = levels([4, 1, 1]);
    const together = left.map((sample, index) => sample + right[index]!);
    expect(Math.max(...together) - Math.min(...together)).toBeLessThan(0.001);
  });

  it("picks up at any place in the cycle", () => {
    const whole = levels([4, 1, 0])[0].subarray(SECOND / 8);
    const [joined] = levels([4, 1, 0], 0.5);
    const difference = whole.map((sample, index) => Math.abs(sample - joined[index]!));
    expect(Math.max(...difference)).toBeLessThan(0.001);
  });

  it("does not click when the song jumps", () => {
    const voice = new EffectVoices(module).start("tremolo", RATE);
    const settings = [1, 1, 0];
    const [before] = run(voice, settings, () => 1, BLOCK_FRAMES);
    voice.moveTo(0.25);
    const [after] = run(voice, settings, () => 1, SECOND / 5);
    const both = [...before, ...after];
    const steps = both.slice(1).map((sample, index) => Math.abs(sample - both[index]!));
    expect(Math.max(...steps)).toBeLessThan(0.005);
    expect(after[SECOND / 10]).toBeCloseTo(0.5 + 0.5 * Math.cos(0.2 * Math.PI), 2);
  });
});

describe("phaser", () => {
  it("cuts three notches, which feedback leaves where they are", () => {
    // Six stages turn the phase half around at 15, 45 and 75 degrees each.
    for (const degrees of [15, 45, 75]) {
      const notch = 800 * Math.tan((degrees * Math.PI) / 180);
      expect(levelAt(render("phaser", [0.05, 0, 0, 0.5], sine(notch))[0], notch)).toBeLessThan(0.02);
      expect(levelAt(render("phaser", [0.05, 0, 0.7, 0.5], sine(notch))[0], notch)).toBeLessThan(0.25);
    }
    const open = 800 * Math.tan(Math.PI / 6);
    expect(levelAt(render("phaser", [0.05, 0, 0, 0.5], sine(open))[0], open)).toBeGreaterThan(0.45);
  });

  it("sweeps its notches at its rate, with the sides a quarter of a cycle apart", () => {
    const quietest = (side: Float32Array) => {
      const levels = Array.from({ length: 50 }, (_, part) =>
        loudness(side.subarray((part * SECOND) / 50, ((part + 1) * SECOND) / 50)),
      );
      return levels.indexOf(Math.min(...levels)) / 50;
    };
    // At full depth, the middle notch is at 3.2 kHz a quarter into the left side's cycle.
    const [left, right] = render("phaser", [1, 1, 0, 0.5], sine(3200));
    expect(quietest(left)).toBeCloseTo(0.25, 1);
    const fromStart = quietest(right);
    expect(Math.min(fromStart, 1 - fromStart)).toBeLessThan(0.05);
  });

  it("feeds back without getting much louder, and dies away", () => {
    const voice = new EffectVoices(module).start("phaser", RATE);
    const [loud] = run(voice, [0.4, 1, 0.9, 1], noise());
    expect(Math.abs(inDb(loudness(loud) / Math.sqrt(1 / 3)))).toBeLessThan(1);
    const [after] = run(voice, [0.4, 1, 0.9, 1], () => 0, 3 * SECOND);
    expect(Math.max(...after.subarray(SECOND).map(Math.abs))).toBeLessThan(0.001);
    expect(after.at(-1)).toBe(0);
  });
});

describe("bitcrusher", () => {
  const FULL_RATE = 40_000;

  it("leaves only as many levels as its bits", () => {
    const [left] = render("bitcrusher", [3, FULL_RATE, 1], sine(100, 1));
    const steps = [...new Set(left)].sort((a, b) => a - b);
    expect(steps).toHaveLength(9);
    steps.forEach((step, index) => expect(step).toBeCloseTo(index / 4 - 1, 4));
  });

  it("is hard to tell from the sound at 16 bits", () => {
    const signal = sine(100);
    const [left] = render("bitcrusher", [16, FULL_RATE, 1], signal);
    const difference = left.map((sample, index) => Math.abs(sample - signal(index)));
    // The sound moves this far in one sample, which is how long it can be held.
    expect(Math.max(...difference)).toBeLessThan(0.35 * Math.sin((2 * Math.PI * 100) / RATE) + 2 ** -15);
  });

  it("holds each sample for as long as its rate says", () => {
    const [left] = render("bitcrusher", [16, 1000, 1], sine(50, 1));
    const changes = left.reduce((count, sample, at) => count + Number(at > 0 && sample !== left[at - 1]), 0);
    // Two of the twenty samples in each wave can repeat the one before, at its top and bottom.
    expect(changes).toBeGreaterThan(890);
    expect(changes).toBeLessThanOrEqual(1000);
  });
});

describe("limiter", () => {
  const LATE = effectLatencyFrames("limiter", RATE);

  it("lets no peak pass the ceiling, on either side", () => {
    const hiss = noise();
    const ceiling = 10 ** (-3 / 20);
    for (const side of render("limiter", [18, -3, 0.05], (index) => hiss(index) * Number(index % 9000 < 3000))) {
      const highest = Math.max(...side.map(Math.abs));
      expect(highest).toBeLessThanOrEqual(ceiling * 1.000001);
      expect(highest).toBeGreaterThan(ceiling * 0.9);
    }
  });

  it("leaves sound below the ceiling as it is, only later", () => {
    const signal: Signal = (index) => sine(100)(index) + 0.01;
    const [left] = render("limiter", [0, -1, 0.2], signal);
    const expected = left.map((_, index) => (index < LATE ? 0 : signal(index - LATE)));
    expect(left).toEqual(expected);
  });

  it("comes back up as fast as its release", () => {
    // A click ten times over the ceiling, on top of a quiet steady level.
    const [left] = render("limiter", [0, 0, 0.1], (index) => (index === 0 ? 10 : 0.01));
    const gainAt = (seconds: number) => left[LATE + Math.round(seconds * RATE)]! / 0.01;
    expect(gainAt(0.01)).toBeLessThan(0.25);
    expect(gainAt(0.1)).toBeCloseTo(1 - 0.9 * Math.exp(-1), 1);
    expect(gainAt(0.9)).toBeGreaterThan(0.999);
  });
});

describe("gate", () => {
  const LATE = effectLatencyFrames("gate", RATE);
  const HALF = SECOND / 2;
  /** Loud for half a second, then quiet. */
  const fallingTone: Signal = (index) => sine(100, index < HALF ? 0.5 : 0.005)(index);

  it("opens before a loud sound, and leaves it as it is", () => {
    const lateTone: Signal = (index) => (index < HALF ? 0 : sine(100, 0.5)(index));
    const [left] = render("gate", [-20, 0.1, -60], (index) => lateTone(index) + 0.001);
    expect(left[HALF - LATE]).toBeCloseTo(0, 5);
    const loudFrom = HALF + 2 * LATE;
    const expected = left.subarray(loudFrom).map((_, index) => lateTone(loudFrom + index - LATE) + 0.001);
    expect(left.subarray(loudFrom)).toEqual(expected);
  });

  it("fades what is quiet down to its floor", () => {
    const quiet = (floor: number) =>
      loudness(render("gate", [-20, 0.05, floor], fallingTone)[0].subarray(0.9 * SECOND));
    const full = 0.005 / Math.sqrt(2);
    expect(quiet(-60)).toBeLessThan(full * 0.0001);
    expect(inDb(quiet(-20) / full)).toBeCloseTo(-20, 1);
    expect(inDb(quiet(0) / full)).toBeCloseTo(0, 3);
  });

  it("stays open between the waves of a low note", () => {
    const [left] = render("gate", [-12, 0.02, -60], sine(30, 0.5));
    const signal = sine(30, 0.5);
    for (let index = 0.1 * SECOND; index < SECOND; index += 1) {
      expect(left[index]).toBeCloseTo(signal(index - LATE), 6);
    }
  });
});

describe("ducker", () => {
  const LATE = effectLatencyFrames("ducker", RATE);
  /** A steady sound at full level, while another one plays. */
  const duck = (settings: number[], other: Signal, frames = SECOND) => {
    const voice = new EffectVoices(module).start("ducker", RATE);
    const steady = new Float32Array(BLOCK_FRAMES).fill(1);
    const output: Sides = [new Float32Array(frames), new Float32Array(frames)];
    for (let from = 0; from < frames; from += BLOCK_FRAMES) {
      const heard = Float32Array.from({ length: BLOCK_FRAMES }, (_, index) => other(from + index));
      voice.process(settings, [steady, steady, heard, heard], output.map((side) => side.subarray(from, from + BLOCK_FRAMES)));
    }
    return output[0];
  };

  it("leaves the sound as it is while the other one is quiet, only later", () => {
    const left = duck([-18, 4, 0.01, 0.2, 6], sine(50, 0.1));
    expect(left).toEqual(left.map((_, index) => Number(index >= LATE)));
  });

  it("turns the sound down by the ratio, the threshold and the knee", () => {
    const settled = (settings: number[]) => inDb(duck(settings, () => 0.5).at(-1)!);
    const level = inDb(0.5);
    expect(settled([-18, 4, 0.001, 0.2, 0])).toBeCloseTo((-3 / 4) * (level + 18), 2);
    expect(settled([-18, 4, 0.001, 0.2, 6])).toBeCloseTo((-3 / 4) * (level + 18 - 3), 2);
    expect(settled([-12, 4, 0.001, 0.2, 12])).toBeCloseTo(((-3 / 4) * (level + 12) ** 2) / 24, 2);
    expect(settled([-18, 1, 0.001, 0.2, 0])).toBe(0);
  });

  it("is down by the time a hit is heard, and comes back as fast as its release", () => {
    const hitAt = SECOND / 4;
    const hitFrames = 0.05 * RATE;
    const left = duck([-30, 20, 0.005, 0.2, 0], (index) =>
      index >= hitAt && index < hitAt + hitFrames ? 1 : 0,
    );
    const depth = -0.95 * 30;
    expect(left[hitAt - 1]).toBe(1);
    expect(inDb(left[hitAt + LATE]!)).toBeLessThan(0.9 * depth);
    expect(inDb(left[hitAt + hitFrames - 1]!)).toBeCloseTo(depth, 1);
    expect(inDb(left[hitAt + hitFrames + 0.2 * RATE]!)).toBeCloseTo(depth * Math.exp(-3), 0);
  });

  it("does not follow the single waves of a low kick", () => {
    const left = duck([-18, 4, 0.01, 0.2, 6], sine(50, 0.5)).subarray(SECOND / 2);
    expect(inDb(Math.max(...left) / Math.min(...left))).toBeLessThan(1.5);
  });
});

describe("utility", () => {
  /** What it makes of steady levels on the two sides. */
  const adjusted = (settings: number[], left: number, right: number) =>
    run(new EffectVoices(module).start("utility", RATE), settings, () => left, BLOCK_FRAMES, () => right).map(
      (side) => side.at(-1)!,
    );

  it("leaves the sound exactly as it is with nothing set", () => {
    expect(adjusted([0, 1, 0, 0, 0], 0.5, -0.25)).toEqual([0.5, -0.25]);
  });

  it("sets the level", () => {
    const [left] = adjusted([-6, 1, 0, 0, 0], 0.5, 0.5);
    expect(inDb(left! / 0.5)).toBeCloseTo(-6, 3);
  });

  it("goes from mono to twice as wide", () => {
    expect(adjusted([0, 0, 0, 0, 0], 0.5, 0.25)).toEqual([0.375, 0.375]);
    expect(adjusted([0, 2, 0, 0, 0], 0.5, 0.25)).toEqual([0.625, 0.125]);
    expect(adjusted([0, 2, 1, 0, 0], 0.5, 0.25)).toEqual([0.375, 0.375]);
  });

  it("flips a side before it mixes them", () => {
    expect(adjusted([0, 1, 0, 1, 0], 0.5, 0.25)).toEqual([-0.5, 0.25]);
    expect(adjusted([0, 1, 0, 0, 1], 0.5, 0.25)).toEqual([0.5, -0.25]);
    expect(adjusted([0, 1, 1, 0, 1], 0.5, 0.5)).toEqual([0, 0]);
  });
});

describe("deesser", () => {
  const settings = (thresholdDb = -30, rangeDb = 12) => [6000, thresholdDb, rangeDb];
  const change = (hz: number, level: number, chosen = settings()) =>
    inDb(levelAt(render("deesser", chosen, sine(hz, level))[0], hz) / level);

  it("turns down loud highs by at most its range", () => {
    expect(change(9000, 0.5)).toBeLessThan(-10);
    expect(change(9000, 0.5)).toBeGreaterThan(-12.1);
  });

  it("leaves loud lows and quiet highs alone", () => {
    expect(change(300, 0.5)).toBeCloseTo(0, 1);
    expect(change(9000, 0.01)).toBeCloseTo(0, 2);
  });

  it("leaves every sample as it is with no range", () => {
    const signal = noise();
    const heard: number[] = [];
    const [left] = render("deesser", settings(-60, 0), (index) => (heard[index] = 0.5 * signal(index)));
    expect(left).toEqual(Float32Array.from(heard));
  });

  it("stays calm where its frequency is too high for the sample rate", () => {
    const voice = new EffectVoices(module).start("deesser", 16_000);
    const [left] = run(voice, [12_000, -30, 24], sine(900, 0.3));
    expect(Math.max(...left.map(Math.abs))).toBeLessThan(0.31);
  });

  it("keeps the voice under a loud S", () => {
    const voice = sine(300, 0.3);
    const hiss = sine(9000, 0.3);
    const [left] = render("deesser", settings(), (index) => voice(index) + hiss(index));
    expect(inDb(levelAt(left, 300) / 0.3)).toBeCloseTo(0, 1);
    expect(inDb(levelAt(left, 9000) / 0.3)).toBeLessThan(-10);
  });
});

it("says how late each effect plays", () => {
  const { latencyFrames } = new WebAssembly.Instance(module).exports as unknown as {
    latencyFrames(effect: number, sampleRate: number): number;
  };
  for (const sampleRate of [44_100, 48_000, 88_200, 96_000, 192_000]) {
    for (const [effect, type] of EFFECT_TYPES.entries()) {
      expect(latencyFrames(effect, sampleRate)).toBe(effectLatencyFrames(type, sampleRate));
    }
  }
});

describe("EffectVoices", () => {
  it("keeps voices apart, and starts a reused one clean", () => {
    const voices = new EffectVoices(module);
    const alone = render("flanger", [0.25, 0.7, 0.9, 1], sine(200), 4096)[0];
    const first = voices.start("flanger", RATE);
    run(first, [0.25, 0.7, 0.9, 1], noise(), 4096);
    first.release();
    const reused = voices.start("flanger", RATE);
    expect(run(reused, [0.25, 0.7, 0.9, 1], sine(200), 4096)[0]).toEqual(alone);
    // More than the memory it starts with.
    const many = Array.from({ length: 40 }, () => voices.start("distortion", RATE));
    for (const voice of many) run(voice, [24, 5000, 1], noise(), BLOCK_FRAMES);
    expect(run(voices.start("flanger", RATE), [0.25, 0.7, 0.9, 1], sine(200), 4096)[0]).toEqual(alone);
  });

  it("plays silence without an input", () => {
    const output = [new Float32Array(BLOCK_FRAMES).fill(1), new Float32Array(BLOCK_FRAMES).fill(1)];
    new EffectVoices(module).start("distortion", RATE).process([24, 5000, 1], [], output);
    expect(output.flatMap((side) => [...side]).every((sample) => sample === 0)).toBe(true);
  });
});
