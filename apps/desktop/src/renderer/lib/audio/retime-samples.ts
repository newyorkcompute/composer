import type { TimedHit } from "@composer/song/clip-timing-schema";
import { isMoved } from "@composer/song/clip-timing";
import type { SamplesInput } from "./render-buffer-in-worker";
import { renderStretch, type StretchStep } from "./stretch-samples";

export interface RetimeInput extends SamplesInput {
  hits: readonly Pick<TimedHit, "at" | "to">[];
}

/** Stretched at normal speed around each run, so that the stretcher has settled. */
const RUN_PADDING_SECONDS = 0.2;

/** Hits closer than this fade straight into each other, with nothing stretched between. */
const CLOSE_HITS_SECONDS = 0.07;

const FADE_SECONDS = 0.008;

/** The recording is kept as played from at most this long before a hit. */
const KEPT_BEFORE_SECONDS = 0.025;

/** The recording is kept as played for this long after a hit, give or take. */
const KEPT_AFTER_SECONDS = { least: 0.03, most: 0.08 };

/** How finely to look for the place where two sounds line up best, in samples. */
const SEARCH_STEP = 8;

/** In samples. */
interface Anchor {
  at: number;
  to: number;
}

/** Neighboring anchors with moved sound between them. The first and last stay put. */
type Run = Anchor[];

/**
 * Move hits of a recording and stretch the sound between them to fit. The stretcher
 * alone smears attacks, so each hit is the recording itself, faded into the
 * stretched sound around it where the two line up best.
 */
export async function retimeSamples({
  channels,
  sampleRate,
  hits,
}: RetimeInput): Promise<Float32Array<ArrayBuffer>[]> {
  const retimed = channels.map((samples) => samples.slice());
  const runs = findRuns(hits, channels[0]!.length, sampleRate);
  if (runs.length === 0) return retimed;

  const { steps, runStarts, length } = scheduleRuns(runs, sampleRate);
  const stretched = await renderStretch({
    channels,
    sampleRate,
    semitones: 0,
    steps,
    length,
  });
  const recordedMix = mixDown(channels);
  const stretchedMix = mixDown(stretched);
  runs.forEach((run, runIndex) => {
    const stretchedOffset = runStarts[runIndex]! - run[0]!.to;
    for (let index = 1; index < run.length; index += 1) {
      const layers = layerGap(run[index - 1]!, run[index]!, stretchedOffset, {
        recorded: recordedMix,
        stretched: stretchedMix,
        sampleRate,
      });
      retimed.forEach((output, channel) =>
        writeLayers(
          output,
          layers,
          { recorded: channels[channel]!, stretched: stretched[channel]! },
          run[index]!.to,
        ),
      );
    }
  });
  return retimed;
}

function findRuns(
  hits: RetimeInput["hits"],
  length: number,
  sampleRate: number,
): Run[] {
  const runs: Run[] = [];
  let lastStill: Anchor = { at: 0, to: 0 };
  let moved: Anchor[] = [];
  const closeRun = (still: Anchor) => {
    if (moved.length > 0) runs.push([lastStill, ...moved, still]);
    lastStill = still;
    moved = [];
  };
  for (const hit of hits) {
    const at = Math.round(hit.at * sampleRate);
    const to = Math.round(hit.to * sampleRate);
    if (Math.max(at, to) >= length) break;
    if (isMoved(hit)) moved.push({ at, to });
    else closeRun({ at, to: at });
  }
  closeRun({ at: length, to: length });
  return runs;
}

/** Lay the runs end to end, so that only moved sound is stretched. */
function scheduleRuns(runs: readonly Run[], sampleRate: number) {
  const padding = Math.round(RUN_PADDING_SECONDS * sampleRate);
  const steps: StretchStep[] = [];
  const runStarts: number[] = [];
  let length = 0;
  for (const run of runs) {
    const first = run[0]!;
    const last = run.at(-1)!;
    const start = length + padding;
    const addStep = (output: number, input: number, rate: number) =>
      steps.push({ output: output / sampleRate, input: input / sampleRate, rate });
    addStep(length, first.at - padding, 1);
    for (let index = 1; index < run.length; index += 1) {
      const from = run[index - 1]!;
      const next = run[index]!;
      const rate = (next.at - from.at) / (next.to - from.to);
      addStep(start + from.to - first.to, from.at, rate);
    }
    length = start + last.to - first.to + padding;
    addStep(length - padding, last.at, 1);
    runStarts.push(start);
  }
  return { steps, runStarts, length };
}

type Source = "recorded" | "stretched";

/** Sound that fades in over `fade` samples from `start`, on top of the layer before. */
interface Layer {
  start: number;
  fade: number;
  source: Source;
  /** From a position in the output to the same moment in the source. */
  offset: number;
}

/** What to play from one anchor to the next. */
function layerGap(
  from: Anchor,
  next: Anchor,
  stretchedOffset: number,
  { sampleRate, ...sounds }: Record<Source, Float32Array> & { sampleRate: number },
): Layer[] {
  const fade = Math.round(FADE_SECONDS * sampleRate);
  const recordedGap = next.at - from.at;
  const gap = next.to - from.to;
  const shorterGap = Math.min(recordedGap, gap);
  const kept: Layer = {
    start: from.to,
    fade: 0,
    source: "recorded",
    offset: from.at - from.to,
  };
  const fadeInto = (layer: Layer, onto: Layer, earliest: number, latest: number) => ({
    ...layer,
    fade,
    start: findBestFade(
      { samples: sounds[layer.source], offset: layer.offset },
      { samples: sounds[onto.source], offset: onto.offset },
      earliest,
      latest,
      fade,
    ),
  });
  const upcoming: Layer = { ...kept, offset: next.at - next.to };

  if (Math.max(recordedGap, gap) < CLOSE_HITS_SECONDS * sampleRate) {
    const latest = from.to + shorterGap - Math.round(1.5 * fade);
    const earliest = from.to + Math.max(gap - recordedGap, Math.round(shorterGap / 3));
    return [kept, fadeInto(upcoming, kept, Math.min(earliest, latest), latest)];
  }
  const keptAfter = Math.min(KEPT_AFTER_SECONDS.most * sampleRate, 0.45 * shorterGap);
  const leastAfter = Math.min(KEPT_AFTER_SECONDS.least * sampleRate, 0.6 * keptAfter);
  const keptBefore = Math.min(KEPT_BEFORE_SECONDS * sampleRate, 0.4 * shorterGap);
  const middle: Layer = { ...kept, source: "stretched", offset: stretchedOffset };
  const body = fadeInto(
    middle,
    kept,
    Math.round(from.to + leastAfter - fade / 2),
    Math.round(from.to + keptAfter - fade / 2),
  );
  const attack = fadeInto(
    upcoming,
    middle,
    Math.round(next.to - keptBefore - fade / 2),
    Math.round(next.to - 1.5 * fade),
  );
  return [kept, body, attack];
}

interface PlacedSamples {
  samples: Float32Array;
  offset: number;
}

/** Where to start a fade so that the two sounds are most alike while both can be heard. */
function findBestFade(
  one: PlacedSamples,
  other: PlacedSamples,
  earliest: number,
  latest: number,
  fade: number,
): number {
  let best = earliest;
  let bestLikeness = -Infinity;
  for (let start = earliest; start <= latest; start += SEARCH_STEP) {
    let product = 0;
    let onePower = 0;
    let otherPower = 0;
    for (let index = start; index < start + fade; index += 1) {
      const a = one.samples[index + one.offset] ?? 0;
      const b = other.samples[index + other.offset] ?? 0;
      product += a * b;
      onePower += a * a;
      otherPower += b * b;
    }
    const likeness = product / Math.sqrt(onePower * otherPower + 1e-9);
    if (likeness > bestLikeness) {
      bestLikeness = likeness;
      best = start;
    }
  }
  return best;
}

function writeLayers(
  output: Float32Array,
  layers: readonly Layer[],
  sounds: Record<Source, Float32Array>,
  end: number,
): void {
  for (const { start, fade, source, offset } of layers) {
    const samples = sounds[source];
    for (let index = start; index < end; index += 1) {
      const share =
        index - start < fade
          ? Math.sin((Math.PI / 2) * ((index - start + 0.5) / fade)) ** 2
          : 1;
      const sample = samples[index + offset] ?? 0;
      output[index] = share * sample + (1 - share) * output[index]!;
    }
  }
}

function mixDown(channels: readonly Float32Array[]): Float32Array {
  const [first, ...others] = channels;
  if (others.length === 0) return first!;
  const mix = first!.slice();
  for (const samples of others) {
    for (let index = 0; index < mix.length; index += 1) mix[index]! += samples[index]!;
  }
  return mix;
}
