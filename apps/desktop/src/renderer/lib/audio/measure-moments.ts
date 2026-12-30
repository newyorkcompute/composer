import { runWorker } from "@/lib/music/run-worker";
import type { MeasuredMix, RenderedMix } from "./mix-sound";

/** Measures sound on a thread of its own, so that a song that is playing isn't disturbed. */
export function measureMomentsInWorker(mix: RenderedMix): Promise<MeasuredMix> {
  return runWorker<RenderedMix, MeasuredMix>(
    new Worker(new URL("./measure-moments.worker.ts", import.meta.url), { type: "module" }),
    mix,
    [mix.song, ...mix.channels].flat().map(({ buffer }) => buffer),
  );
}
