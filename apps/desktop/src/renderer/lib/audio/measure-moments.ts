import { runWorker } from "@/lib/music/run-worker";
import type { MixSound, RenderedMoments } from "./mix-sound";

/** Measures sound on a thread of its own, so that a song that is playing isn't disturbed. */
export function measureMomentsInWorker(moments: RenderedMoments): Promise<RenderedMoments<MixSound>> {
  return runWorker<RenderedMoments, RenderedMoments<MixSound>>(
    new Worker(new URL("./measure-moments.worker.ts", import.meta.url), { type: "module" }),
    moments,
    [moments.song, ...moments.channels].flat(2).map(({ buffer }) => buffer),
  );
}
