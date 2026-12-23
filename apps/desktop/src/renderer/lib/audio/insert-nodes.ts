import * as Tone from "tone";
import type { TrackInsertOf, TrackInsertType } from "@composer/desktop/shared/track-inserts";
import { EQ_BANDS } from "./eq-bands";

/** How long a changed setting takes to arrive, so a dragged control doesn't click. */
const PARAM_RAMP_SECONDS = 0.02;
/** A new reverb tail takes a while to make, so wait until its control rests. */
const REVERB_REBUILD_DELAY_MS = 120;
const REVERB_CROSSFADE_SECONDS = 0.05;

/** The sound of one device. */
export interface InsertNode<T extends TrackInsertType> {
  input: Tone.ToneAudioNode;
  output: Tone.ToneAudioNode;
  update(insert: TrackInsertOf<T>): void;
  /** Settles once the device sounds as set. Rejects when it can't. */
  ready: Promise<void>;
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
  return {
    input: filters[0],
    output: filters[filters.length - 1],
    ready: Promise.resolve(),
    update(next) {
      EQ_BANDS.forEach(({ hz, db, q }, index) => {
        rampParam(filters[index].frequency, next[hz]);
        rampParam(filters[index].gain, next[db]);
        if (q) rampParam(filters[index].Q, next[q]);
      });
    },
    dispose() {
      for (const filter of filters) filter.dispose();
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
    update(next) {
      rampParam(compressor.threshold, next.thresholdDb);
      rampParam(compressor.ratio, next.ratio);
      rampParam(compressor.attack, next.attackSeconds);
      rampParam(compressor.release, next.releaseSeconds);
      rampParam(compressor.knee, next.kneeDb);
    },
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
  const output = new Tone.Gain(1);
  const tailOf = ({ decaySeconds, preDelaySeconds }: TrackInsertOf<"reverb">) =>
    `${decaySeconds}:${preDelaySeconds}`;
  const createVoice = (settings: TrackInsertOf<"reverb">, level: number): ReverbVoice => {
    const voice = {
      reverb: new Tone.Reverb({
        decay: settings.decaySeconds,
        preDelay: settings.preDelaySeconds,
        wet: settings.wet,
      }),
      level: new Tone.Gain(level),
      tail: tailOf(settings),
    };
    voice.reverb.connect(voice.level);
    voice.level.connect(output);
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
    next.reverb.wet.value = settings.wet;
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
    output,
    ready: current.reverb.ready,
    update(next) {
      settings = next;
      rampParam(current.reverb.wet, next.wet);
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
      output.dispose();
    },
  };
}

const CREATE_NODE: {
  [T in TrackInsertType]: (insert: TrackInsertOf<T>) => InsertNode<T>;
} = {
  eq: createEq,
  compressor: createCompressor,
  reverb: createReverb,
};

export function createInsertNode<T extends TrackInsertType>(insert: TrackInsertOf<T>): InsertNode<T> {
  const create: (insert: TrackInsertOf<T>) => InsertNode<T> = CREATE_NODE[insert.type];
  return create(insert);
}
