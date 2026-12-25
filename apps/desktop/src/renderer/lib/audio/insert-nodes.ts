import * as Tone from "tone";
import {
  TRACK_INSERT_PARAM_SPECS,
  type TrackInsertOf,
  type TrackInsertParams,
  type TrackInsertParamSpec,
  type TrackInsertType,
} from "@composer/song/track-inserts";
import type { EffectType } from "@composer/effects/effect-voices";
import { createEffectNode } from "./effect-node";
import { EQ_BANDS } from "./eq-bands";
import { cutQ, HIGH_CUT_OPEN_HZ, LOW_CUT_OPEN_HZ, RESONANCE_FADE_OCTAVES } from "./filter-cuts";
import type { SchedulableParam } from "./track-automation-audio";

/** How long a changed setting takes to arrive, so a dragged control doesn't click. */
const PARAM_RAMP_SECONDS = 0.02;
/** Fine enough to tell low notes apart. */
const SPECTRUM_SIZE = 4096;
/** The longest delay, at the slowest tempo. */
const MAX_DELAY_SECONDS = 6;
/** The echoes go quiet this long before and after their time changes, or the jump would chirp. */
const ECHO_FADE_SECONDS = 0.008;
const ECHO_JUMP_SECONDS = 0.002;
/** A new reverb tail takes a while to make, so wait until its control rests. */
const REVERB_REBUILD_DELAY_MS = 120;
const REVERB_CROSSFADE_SECONDS = 0.05;

/** One audio setting that can move while the sound plays, by hand or along a curve. */
export interface InsertControl<T extends TrackInsertType> {
  param: SchedulableParam & RampableParam;
  /** The device settings it depends on. */
  follows: readonly (keyof TrackInsertParams<T> & string)[];
  value(insert: TrackInsertOf<T>): number;
  /** The shape it moves in while its settings follow a straight line on their lanes. */
  curve: "linear" | "exponential";
  /** Values of those settings at which that shape changes. */
  bends?: Partial<Record<string, number>>;
}

/** The sound of one device. */
export interface InsertNode<T extends TrackInsertType> {
  input: Tone.ToneAudioNode;
  output: Tone.ToneAudioNode;
  controls: readonly InsertControl<T>[];
  /** On a device that moves by itself. */
  movement?: {
    /** How many times it moves back and forth in a second. */
    rate: InsertControl<T>;
    /** Puts it at a place in its cycle, from 0 to 1, at this audio time. */
    moveTo(turns: number, audioTime: number): void;
  };
  /** For the settings that no control covers. */
  update?(insert: TrackInsertOf<T>, secondsPerBeat: number): void;
  /** Settles once the device sounds as set. Rejects when it can't. */
  ready: Promise<void>;
  /** The sound that leaves the device, where its editor draws it. */
  analyser?: Tone.Analyser;
  dispose(): void;
}

type RampableParam = {
  linearRampTo(value: number, rampTime: number, startTime: number): unknown;
};

/** Straight away: Tone's own "now" is later, to leave room for scheduling. */
export function rampParam(
  param: RampableParam,
  value: number,
  seconds = PARAM_RAMP_SECONDS,
  delaySeconds = 0,
): void {
  param.linearRampTo(value, seconds, Tone.immediate() + delaySeconds);
}

/** A control that is one of the device's settings, as it is. */
function settingControl<T extends TrackInsertType>(
  type: T,
  name: keyof TrackInsertParams<T> & string,
  param: InsertControl<T>["param"],
): InsertControl<T> {
  const specs: readonly TrackInsertParamSpec[] = TRACK_INSERT_PARAM_SPECS[type];
  const isFrequency = specs.some((spec) => spec.name === name && spec.unit === "Hz");
  return {
    param,
    follows: [name],
    value: (insert) => (insert as TrackInsertParams<T>)[name],
    curve: isFrequency ? "exponential" : "linear",
  };
}

function createEq(insert: TrackInsertOf<"eq">): InsertNode<"eq"> {
  const filters = EQ_BANDS.map(
    ({ type, hz, db, q }) =>
      new Tone.BiquadFilter({
        type,
        frequency: insert[hz],
        gain: insert[db],
        ...(q ? { Q: insert[q] } : {}),
      }),
  );
  for (let index = 1; index < filters.length; index += 1) {
    filters[index - 1].connect(filters[index]);
  }
  // A node of its own, because rewiring the chain disconnects everything from the output.
  const output = new Tone.Gain(1);
  const analyser = new Tone.Analyser({ type: "fft", size: SPECTRUM_SIZE, smoothing: 0.8 });
  filters[filters.length - 1].connect(output);
  filters[filters.length - 1].connect(analyser);
  return {
    input: filters[0],
    output,
    analyser,
    ready: Promise.resolve(),
    controls: EQ_BANDS.flatMap(({ hz, db, q }, index) => [
      settingControl("eq", hz, filters[index].frequency),
      settingControl("eq", db, filters[index].gain),
      ...(q ? [settingControl("eq", q, filters[index].Q)] : []),
    ]),
    dispose() {
      for (const node of [...filters, output, analyser]) node.dispose();
    },
  };
}

function createCompressor(insert: TrackInsertOf<"compressor">): InsertNode<"compressor"> {
  const compressor = new Tone.Compressor({
    threshold: insert.thresholdDb,
    ratio: insert.ratio,
    attack: insert.attackSeconds,
    release: insert.releaseSeconds,
    knee: insert.kneeDb,
  });
  return {
    input: compressor,
    output: compressor,
    ready: Promise.resolve(),
    controls: [
      settingControl("compressor", "thresholdDb", compressor.threshold),
      settingControl("compressor", "ratio", compressor.ratio),
      settingControl("compressor", "attackSeconds", compressor.attack),
      settingControl("compressor", "releaseSeconds", compressor.release),
      settingControl("compressor", "kneeDb", compressor.knee),
    ],
    dispose() {
      compressor.dispose();
    },
  };
}

type ReverbVoice = { reverb: Tone.Reverb; level: Tone.Gain; tail: string };

/**
 * A new decay or pre-delay needs a new tail, which takes a moment to make. The old
 * reverb plays until then, and the two are crossfaded.
 */
function createReverb(insert: TrackInsertOf<"reverb">): InsertNode<"reverb"> {
  const input = new Tone.Gain(1);
  const mix = new Tone.CrossFade(insert.wet);
  input.connect(mix.a);
  const tailOf = ({ decaySeconds, preDelaySeconds }: TrackInsertOf<"reverb">) =>
    `${decaySeconds}:${preDelaySeconds}`;
  const createVoice = (settings: TrackInsertOf<"reverb">, level: number): ReverbVoice => {
    const voice = {
      reverb: new Tone.Reverb({
        decay: settings.decaySeconds,
        preDelay: settings.preDelaySeconds,
        wet: 1,
      }),
      level: new Tone.Gain(level),
      tail: tailOf(settings),
    };
    voice.reverb.connect(voice.level);
    voice.level.connect(mix.b);
    return voice;
  };
  const disposeVoice = ({ reverb, level }: ReverbVoice) => {
    reverb.dispose();
    level.dispose();
  };

  let settings = insert;
  let disposed = false;
  let rebuildTimer: ReturnType<typeof setTimeout> | undefined;
  const retired = new Map<ReverbVoice, ReturnType<typeof setTimeout>>();
  let current = createVoice(insert, 1);
  input.connect(current.reverb);

  const rebuild = async () => {
    const next = createVoice(settings, 0);
    try {
      await next.reverb.ready;
    } catch {
      // The old tail keeps playing. The next change tries again.
      disposeVoice(next);
      return;
    }
    if (disposed || next.tail !== tailOf(settings)) {
      disposeVoice(next);
      return;
    }
    const previous = current;
    current = next;
    input.connect(next.reverb);
    rampParam(next.level.gain, 1, REVERB_CROSSFADE_SECONDS);
    rampParam(previous.level.gain, 0, REVERB_CROSSFADE_SECONDS);
    retired.set(
      previous,
      setTimeout(() => {
        retired.delete(previous);
        disposeVoice(previous);
      }, REVERB_CROSSFADE_SECONDS * 2000),
    );
  };

  return {
    input,
    output: mix.output,
    ready: current.reverb.ready,
    controls: [settingControl("reverb", "wet", mix.fade)],
    update(next) {
      settings = next;
      clearTimeout(rebuildTimer);
      if (tailOf(next) !== current.tail) {
        rebuildTimer = setTimeout(() => void rebuild(), REVERB_REBUILD_DELAY_MS);
      }
    },
    dispose() {
      disposed = true;
      clearTimeout(rebuildTimer);
      for (const timer of retired.values()) clearTimeout(timer);
      for (const voice of [current, ...retired.keys()]) disposeVoice(voice);
      input.dispose();
      mix.dispose();
    },
  };
}

/** The browser makes every loop of nodes this many samples longer. */
const LOOP_LATENCY_SAMPLES = 128;

/**
 * Tone's FeedbackDelay plays each repeat a little later than the last, because of the loop's own
 * latency. Here the first echo has a delay outside the loop, and the loop's delay is shortened.
 */
function createDelay(insert: TrackInsertOf<"delay">, secondsPerBeat: number): InsertNode<"delay"> {
  const times = ({ timeBeats }: TrackInsertOf<"delay">, beatSeconds: number) => {
    const echo = timeBeats * beatSeconds;
    return { echo, loop: echo - LOOP_LATENCY_SAMPLES / Tone.getContext().sampleRate };
  };
  let { echo, loop } = times(insert, secondsPerBeat);
  const input = new Tone.Gain(1);
  const firstEcho = new Tone.Delay(echo, MAX_DELAY_SECONDS);
  const echoes = new Tone.Gain(1);
  const feedback = new Tone.Gain(insert.feedback);
  const loopDelay = new Tone.Delay(loop, MAX_DELAY_SECONDS);
  // Otherwise the echoes still ringing fold to mono when the stereo clip that made them ends.
  for (const delay of [firstEcho, loopDelay]) {
    delay.channelCount = 2;
    delay.channelCountMode = "explicit";
  }
  const mix = new Tone.CrossFade(insert.wet);
  input.connect(mix.a);
  input.connect(firstEcho);
  firstEcho.connect(echoes);
  echoes.connect(mix.b);
  echoes.connect(feedback);
  feedback.connect(loopDelay);
  loopDelay.connect(echoes);
  return {
    input,
    output: mix.output,
    ready: Promise.resolve(),
    controls: [
      settingControl("delay", "feedback", feedback.gain),
      settingControl("delay", "wet", mix.fade),
    ],
    update(next, nextSecondsPerBeat) {
      const time = times(next, nextSecondsPerBeat);
      if (time.echo !== echo) {
        ({ echo, loop } = time);
        rampParam(echoes.gain, 0, ECHO_FADE_SECONDS);
        rampParam(firstEcho.delayTime, echo, ECHO_JUMP_SECONDS, ECHO_FADE_SECONDS);
        rampParam(loopDelay.delayTime, loop, ECHO_JUMP_SECONDS, ECHO_FADE_SECONDS);
        rampParam(echoes.gain, 1, ECHO_FADE_SECONDS, ECHO_FADE_SECONDS + ECHO_JUMP_SECONDS);
      }
    },
    dispose() {
      for (const node of [input, firstEcho, echoes, feedback, loopDelay, mix]) node.dispose();
    },
  };
}

function createFilter(insert: TrackInsertOf<"filter">): InsertNode<"filter"> {
  const createCut = (
    type: "highpass" | "lowpass",
    name: "lowCutHz" | "highCutHz",
    fullResonanceHz: number,
    openHz: number,
  ) => {
    const q = (settings: TrackInsertOf<"filter">) =>
      cutQ(settings[name], openHz, settings.resonanceDb);
    const node = new Tone.BiquadFilter({ type, frequency: insert[name], Q: q(insert) });
    const controls: InsertControl<"filter">[] = [
      settingControl("filter", name, node.frequency),
      {
        param: node.Q,
        follows: [name, "resonanceDb"],
        value: q,
        curve: "linear",
        bends: { [name]: fullResonanceHz },
      },
    ];
    return { node, controls };
  };
  const fade = 2 ** RESONANCE_FADE_OCTAVES;
  const lowCut = createCut("highpass", "lowCutHz", LOW_CUT_OPEN_HZ * fade, LOW_CUT_OPEN_HZ);
  const highCut = createCut("lowpass", "highCutHz", HIGH_CUT_OPEN_HZ / fade, HIGH_CUT_OPEN_HZ);
  lowCut.node.connect(highCut.node);
  return {
    input: lowCut.node,
    output: highCut.node,
    ready: Promise.resolve(),
    controls: [...lowCut.controls, ...highCut.controls],
    dispose() {
      lowCut.node.dispose();
      highCut.node.dispose();
    },
  };
}

/** One of Composer's own effects. The effects package makes its sound. */
function createEffect<T extends EffectType>(insert: TrackInsertOf<T>): InsertNode<T> {
  const { settings, moveTo, ...node } = createEffectNode(insert);
  const controls = settings.map(({ name, signal }) =>
    settingControl<T>(insert.type, name as keyof TrackInsertParams<T> & string, signal),
  );
  const rate = controls.find(({ follows }) => follows.some((name) => name === "rateHz"));
  return { ...node, controls, ...(rate ? { movement: { rate, moveTo } } : {}) };
}

const CREATE_NODE: {
  [T in TrackInsertType]: (insert: TrackInsertOf<T>, secondsPerBeat: number) => InsertNode<T>;
} = {
  eq: createEq,
  compressor: createCompressor,
  limiter: createEffect,
  gate: createEffect,
  reverb: createReverb,
  delay: createDelay,
  filter: createFilter,
  distortion: createEffect,
  saturator: createEffect,
  bitcrusher: createEffect,
  chorus: createEffect,
  flanger: createEffect,
  phaser: createEffect,
  tremolo: createEffect,
};

export function createInsertNode<T extends TrackInsertType>(
  insert: TrackInsertOf<T>,
  secondsPerBeat: number,
): InsertNode<T> {
  const create: (insert: TrackInsertOf<T>, secondsPerBeat: number) => InsertNode<T> =
    CREATE_NODE[insert.type];
  return create(insert, secondsPerBeat);
}
