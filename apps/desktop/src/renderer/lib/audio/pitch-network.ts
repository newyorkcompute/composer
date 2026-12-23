import model from "@/assets/swift-f0/model.json";

/** Values by channel, then row, then frame. */
export interface Grid {
  channels: number;
  rows: number;
  frames: number;
  /** Each row has one silent frame on both sides, which kernels three frames wide reach into. */
  data: Float32Array;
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

export function decodeFloats(base64: string): Float32Array {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  return new Float32Array(bytes.buffer);
}

export function createGrid(channels: number, rows: number, frames: number): Grid {
  return { channels, rows, frames, data: new Float32Array(channels * rows * (frames + 2)) };
}

/** Where a row's first frame is in the grid's data. */
export function rowStart(grid: Grid, channel: number, row: number): number {
  return (channel * grid.rows + row) * (grid.frames + 2) + 1;
}

/** How strongly each frame points to each pitch step, and whether it has a pitch (0 to 1). */
export function runPitchNetwork(spectrograms: Grid): {
  salience: Grid;
  confidence: Float32Array;
} {
  let features = rectify(convolve(spectrograms, LAYERS[0]!));
  for (const { layers, rowStep } of RESIDUAL_BLOCKS) {
    const inner = rectify(convolve(features, LAYERS[layers[0]]!, { rowStep }));
    features = rectify(add(convolve(inner, LAYERS[layers[1]]!, { rowStep }), features));
  }
  const pitched = rectify(convolve(features, LAYERS[13]!, { rows: PITCH_STEPS }));
  const evidence = voicingEvidence(convolve(pitched, LAYERS[14]!), spectrograms);
  const voicing = convolve(rectify(convolve(evidence, LAYERS[16]!)), LAYERS[17]!);
  return {
    salience: convolve(pitched, LAYERS[15]!),
    confidence: voicing.data
      .subarray(1, 1 + voicing.frames)
      .map((value) => 1 / (1 + Math.exp(-value))),
  };
}

/** The strongest value of each channel, then the average level of the spectrograms. */
function voicingEvidence(pitched: Grid, spectrograms: Grid): Grid {
  const { frames } = pitched;
  const evidence = createGrid(pitched.channels + 1, 1, frames);
  for (let channel = 0; channel < pitched.channels; channel += 1) {
    const target = rowStart(evidence, channel, 0);
    evidence.data.fill(-Infinity, target, target + frames);
    for (let row = 0; row < pitched.rows; row += 1) {
      const source = rowStart(pitched, channel, row);
      for (let frame = 0; frame < frames; frame += 1) {
        evidence.data[target + frame] = Math.max(
          evidence.data[target + frame]!,
          pitched.data[source + frame]!,
        );
      }
    }
  }
  const target = rowStart(evidence, pitched.channels, 0);
  const rowCount = spectrograms.channels * spectrograms.rows;
  for (let row = 0; row < rowCount; row += 1) {
    const source = rowStart(spectrograms, 0, row);
    for (let frame = 0; frame < frames; frame += 1) {
      evidence.data[target + frame]! += spectrograms.data[source + frame]! / rowCount;
    }
  }
  return evidence;
}

/** Rows and frames beyond the edge count as zero. */
function convolve(
  input: Grid,
  { shape, weights, bias }: Layer,
  { rowStep = 1, rows = input.rows }: { rowStep?: number; rows?: number } = {},
): Grid {
  const kernelFrames = shape.at(-1)!;
  // Layers over a single row leave its size out of their shape.
  const kernelRows = shape.length === 4 ? shape[2]! : 1;
  const [outputs, inputs] = shape as [number, number];
  const output = createGrid(outputs, rows, input.frames);
  const rowsBefore = (rowStep * (kernelRows - 1)) / 2;
  let kernel = 0;
  for (let to = 0; to < outputs; to += 1) {
    for (let row = 0; row < rows; row += 1) {
      const start = rowStart(output, to, row);
      output.data.fill(bias[to]!, start, start + input.frames);
    }
    for (let from = 0; from < inputs; from += 1) {
      for (let kernelRow = 0; kernelRow < kernelRows; kernelRow += 1) {
        const offset = kernelRow * rowStep - rowsBefore;
        const firstRow = Math.max(0, -offset);
        const endRow = Math.min(rows, input.rows - offset);
        for (let row = firstRow; row < endRow; row += 1) {
          addScaledRow(
            output.data,
            rowStart(output, to, row),
            input.data,
            rowStart(input, from, row + offset),
            input.frames,
            weights,
            kernel,
            kernelFrames,
          );
        }
        kernel += kernelFrames;
      }
    }
  }
  return output;
}

/** The inner loop, which takes nearly all of the time. */
function addScaledRow(
  output: Float32Array,
  outputStart: number,
  input: Float32Array,
  inputStart: number,
  frames: number,
  weights: Float32Array,
  kernel: number,
  kernelFrames: number,
): void {
  if (kernelFrames === 1) {
    const weight = weights[kernel]!;
    for (let frame = 0; frame < frames; frame += 1) {
      output[outputStart + frame]! += weight * input[inputStart + frame]!;
    }
    return;
  }
  const before = weights[kernel]!;
  const center = weights[kernel + 1]!;
  const after = weights[kernel + 2]!;
  // Carrying values over is a third faster than reading each of them three times.
  let previous = input[inputStart - 1]!;
  let current = input[inputStart]!;
  for (let frame = 0; frame < frames; frame += 1) {
    const next = input[inputStart + frame + 1]!;
    output[outputStart + frame]! += before * previous + center * current + after * next;
    previous = current;
    current = next;
  }
}

function rectify(grid: Grid): Grid {
  for (let i = 0; i < grid.data.length; i += 1) {
    if (grid.data[i]! < 0) grid.data[i] = 0;
  }
  return grid;
}

function add(grid: Grid, other: Grid): Grid {
  for (let i = 0; i < grid.data.length; i += 1) grid.data[i]! += other.data[i]!;
  return grid;
}
