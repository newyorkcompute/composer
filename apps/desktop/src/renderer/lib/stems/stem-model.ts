import * as ort from "onnxruntime-web/webgpu";
import runtimeUrl from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import type { RunStemModel } from "./split-stems";
import { SEGMENT_SAMPLES, SPECTRUM_BINS, SPECTRUM_FRAMES } from "./stem-spectrogram";

/**
 * The first file measures the level of its input. Summing that many values overflows on
 * a graphics card and turns the whole result into NaN, so these steps stay on the processor.
 */
const LEVEL_STEPS = [
  "/ReduceMean",
  "/Sub",
  "/Pow",
  "/ReduceMean_1",
  "/Clip",
  "/Sqrt",
  "/Add",
  "/Div",
  "/ReduceMean_2",
  "/Sub_1",
  "/Pow_1",
  "/ReduceMean_3",
  "/Clip_1",
  "/Sqrt_1",
  "/Add_1",
  "/Div_1",
];

/** The names that the last file gives its two results. */
const SPECTRUM_OUTPUT = "x";
const WAVEFORM_OUTPUT = "xt";

/** Starts the model on the graphics card, or on the processor where there is none to use. */
export async function startStemModel(files: readonly Uint8Array[]): Promise<RunStemModel> {
  ort.env.wasm.wasmPaths = { wasm: runtimeUrl };
  ort.env.wasm.numThreads = 1;
  // Its warnings land in the console as errors, though nothing is wrong.
  ort.env.logLevel = "error";
  const hasGpu = Boolean(await navigator.gpu?.requestAdapter());

  const sessions: ort.InferenceSession[] = [];
  for (const [index, file] of files.entries()) {
    sessions.push(
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- the graphics card sets up one file at a time
      await ort.InferenceSession.create(
        file,
        hasGpu
          ? {
              executionProviders: [
                index === 0 ? { name: "webgpu", forceCpuNodeNames: LEVEL_STEPS } : "webgpu",
              ],
              // Passing results on without a trip through main memory.
              preferredOutputLocation: "gpu-buffer",
            }
          : { executionProviders: ["wasm"] },
      ),
    );
  }

  return async ({ waveform, spectrum }) => {
    const tensors: Record<string, ort.Tensor> = {
      mix: new ort.Tensor("float32", waveform, [1, 2, SEGMENT_SAMPLES]),
      mag: new ort.Tensor("float32", spectrum, [1, 4, SPECTRUM_BINS, SPECTRUM_FRAMES]),
    };
    try {
      for (const session of sessions) {
        const inputs = Object.fromEntries(
          session.inputNames.map((name) => [name, tensors[name]!]),
        );
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- each file needs the results of those before it
        Object.assign(tensors, await session.run(inputs));
      }
      return {
        spectrum: (await tensors[SPECTRUM_OUTPUT]!.getData()) as Float32Array,
        waveform: (await tensors[WAVEFORM_OUTPUT]!.getData()) as Float32Array,
      };
    } finally {
      for (const tensor of Object.values(tensors)) {
        if (tensor.location === "gpu-buffer") tensor.dispose();
      }
    }
  };
}
