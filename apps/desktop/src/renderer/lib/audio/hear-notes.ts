import { runWorker } from "@/lib/music/run-worker";
import type { HeardNote } from "@composer/listen/pitch-notes";

/** The notes of one voice or instrument, from audio at the pitch tracker's sample rate. */
export function hearNotes(samples: Float32Array<ArrayBuffer>): Promise<HeardNote[]> {
  return runWorker<Float32Array, HeardNote[]>(
    new Worker(new URL("./hear-notes.worker.ts", import.meta.url), { type: "module" }),
    samples,
    [samples.buffer],
  );
}
