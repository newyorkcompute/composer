import model from "./swift-f0/model.json";
import { WEIGHTED_SUM_WASM } from "./swift-f0/weighted-sum";

/** Values by channel, then row, then frame, in the memory that WebAssembly adds them up in. */
export interface Grid {
  channels: number;
  rows: number;
  frames: number;
  /** Where the first row's first frame is in `gridValues()`. */
  start: number;
  /** From one row to the next. */
  rowLength: number;
}

interface Layer {
  /** Channels out, channels in, rows and frames. */
  shape: readonly number[];
  weights: Float32Array;
  bias: Float32Array;
}

const LAYERS: readonly Layer[] = model.layers.map(({ shape, weights, bias }) => ({
  shape,
  weights: decodeFloats(weights),
  bias: decodeFloats(bias),
}));

/** Pairs of layers whose result is added to their input, and how far apart their rows reach. */
const RESIDUAL_BLOCKS = [
  { layers: [1, 2], rowStep: 1 },
  { layers: [3, 4], rowStep: 17 },
  { layers: [5, 6], rowStep: 27 },
  { layers: [7, 8], rowStep: 40 },
  { layers: [9, 10], rowStep: 48 },
  { layers: [11, 12], rowStep: 2 },
] as const;
/** The pitch steps the network can answer with. */
export const PITCH_STEPS = 95;

function decodeBytes(base64: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

export function decodeFloats(base64: string): Float32Array {
  return new Float32Array(decodeBytes(base64).buffer);
}

/** Each term of a sum is a row's place and its weight. */
const TERM_BYTES = 8;
/** The terms come first in the memory. The longest sum has 253. */
const TERMS_END = 256 * TERM_BYTES;

const memory = new WebAssembly.Memory({ initial: 1 });
const weightedSum = loadWeightedSum();

function loadWeightedSum() {
  const program = new WebAssembly.Module(decodeBytes(WEIGHTED_SUM_WASM));
  const { weightedSum: sum } = new WebAssembly.Instance(program, { env: { memory } }).exports;
  if (typeof sum !== "function") throw new Error("The pitch network's sum is missing");
  /** Adds up the first `termCount` terms. Places are indexes into `gridValues()`. */
  return (output: number, frames: number, termCount: number, bias: number, floor: number): void => {
    sum(output * 4, frames, 0, termCount * TERM_BYTES, bias, floor);
  };
}

/** The sum works on this many frames at once, so it can write past the end of a row. */
const BLOCK_FRAMES = 16;
/** Silence around each row, which kernels three frames wide reach into. */
const ROW_MARGIN = 8;

let values = new Float32Array(memory.buffer);
/** The places of the terms, in bytes, at even indexes. Their weights are at the odd ones of `values`. */
let terms = new Int32Array(memory.buffer, 0, TERMS_END / 4);
let used = TERMS_END / 4;

/** Every grid's values. Read it again after making a grid, which can move them. */
export const gridValues = (): Float32Array => values;

/** Lets go of every grid. */
export function clearGrids(): void {
  used = TERMS_END / 4;
}

export function createGrid(channels: number, rows: number, frames: number): Grid {
  const rowLength = Math.ceil(frames / BLOCK_FRAMES) * BLOCK_FRAMES + 2 * ROW_MARGIN;
  const grid = { channels, rows, frames, start: used + ROW_MARGIN, rowLength };
  const end = used + channels * rows * rowLength;
  if (end > values.length) {
    memory.grow(Math.ceil(((end - values.length) * 4) / 65_536));
    values = new Float32Array(memory.buffer);
    terms = new Int32Array(memory.buffer, 0, TERMS_END / 4);
  }
  values.fill(0, used, end);
  used = end;
  return grid;
}

/** Where a row's first frame is in `gridValues()`. */
export function rowStart(grid: Grid, channel: number, row: number): number {
  return grid.start + (channel * grid.rows + row) * grid.rowLength;
}

/** How strongly each frame points to each pitch step, and whether it has a pitch (0 to 1). */
export function runPitchNetwork(spectrograms: Grid): {
  salience: Grid;
  confidence: Float32Array;
} {
  let features = convolve(spectrograms, LAYERS[0]!, { rectified: true });
  for (const { layers, rowStep } of RESIDUAL_BLOCKS) {
    const inner = convolve(features, LAYERS[layers[0]]!, { rowStep, rectified: true });
    features = convolve(inner, LAYERS[layers[1]]!, { rowStep, rectified: true, plus: features });
  }
  const pitched = convolve(features, LAYERS[13]!, { rows: PITCH_STEPS, rectified: true });
  const evidence = voicingEvidence(convolve(pitched, LAYERS[14]!), spectrograms);
  const voicing = convolve(convolve(evidence, LAYERS[16]!, { rectified: true }), LAYERS[17]!);
  const salience = convolve(pitched, LAYERS[15]!);
  return {
    salience,
    confidence: values
      .slice(voicing.start, voicing.start + voicing.frames)
      .map((value) => 1 / (1 + Math.exp(-value))),
  };
}

/** The strongest value of each channel, then the average level of the spectrograms. */
function voicingEvidence(pitched: Grid, spectrograms: Grid): Grid {
  const { frames } = pitched;
  const evidence = createGrid(pitched.channels + 1, 1, frames);
  for (let channel = 0; channel < pitched.channels; channel += 1) {
    const target = rowStart(evidence, channel, 0);
    values.fill(-Infinity, target, target + frames);
    for (let row = 0; row < pitched.rows; row += 1) {
      const source = rowStart(pitched, channel, row);
      for (let frame = 0; frame < frames; frame += 1) {
        values[target + frame] = Math.max(
          values[target + frame]!,
          values[source + frame]!,
        );
      }
    }
  }
  const target = rowStart(evidence, pitched.channels, 0);
  const rowCount = spectrograms.channels * spectrograms.rows;
  for (let row = 0; row < rowCount; row += 1) {
    const source = rowStart(spectrograms, 0, row);
    for (let frame = 0; frame < frames; frame += 1) {
      values[target + frame]! += values[source + frame]! / rowCount;
    }
  }
  return evidence;
}

/** Rows and frames beyond the edge count as zero. */
function convolve(
  input: Grid,
  { shape, weights, bias }: Layer,
  {
    rowStep = 1,
    rows = input.rows,
    rectified = false,
    plus,
  }: {
    rowStep?: number;
    rows?: number;
    /** Whether results below zero become zero. */
    rectified?: boolean;
    /** A grid to add to the result. */
    plus?: Grid;
  } = {},
): Grid {
  const kernelFrames = shape.at(-1)!;
  // Layers over a single row leave its size out of their shape.
  const kernelRows = shape.length === 4 ? shape[2]! : 1;
  const [outputs, inputs] = shape as [number, number];
  const output = createGrid(outputs, rows, input.frames);
  const rowsBefore = (rowStep * (kernelRows - 1)) / 2;
  const framesBefore = (kernelFrames - 1) / 2;
  const floor = rectified ? 0 : -Infinity;
  for (let row = 0; row < rows; row += 1) {
    // Every channel adds up the same rows, each with weights of its own.
    const firstKernelRow = Math.max(0, Math.ceil((rowsBefore - row) / rowStep));
    const endKernelRow = Math.min(
      kernelRows,
      Math.floor((input.rows - 1 - row + rowsBefore) / rowStep) + 1,
    );
    let termCount = 0;
    for (let from = 0; from < inputs; from += 1) {
      for (let kernelRow = firstKernelRow; kernelRow < endKernelRow; kernelRow += 1) {
        const start = rowStart(input, from, row + kernelRow * rowStep - rowsBefore) - framesBefore;
        for (let frame = 0; frame < kernelFrames; frame += 1) {
          terms[2 * termCount] = (start + frame) * 4;
          termCount += 1;
        }
      }
    }
    if (plus) termCount += 1;
    for (let to = 0; to < outputs; to += 1) {
      let term = 0;
      for (let from = 0; from < inputs; from += 1) {
        const kernel = (to * inputs + from) * kernelRows * kernelFrames;
        const end = kernel + endKernelRow * kernelFrames;
        for (let index = kernel + firstKernelRow * kernelFrames; index < end; index += 1) {
          values[2 * term + 1] = weights[index]!;
          term += 1;
        }
      }
      if (plus) {
        terms[2 * term] = rowStart(plus, to, row) * 4;
        values[2 * term + 1] = 1;
      }
      const start = rowStart(output, to, row);
      weightedSum(start, input.frames, termCount, bias[to]!, floor);
      // Past the last frame, where the sum can have written too.
      values.fill(0, start + input.frames, start + output.rowLength - ROW_MARGIN);
    }
  }
  return output;
}
