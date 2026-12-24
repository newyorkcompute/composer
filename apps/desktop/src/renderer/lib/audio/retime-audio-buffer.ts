import type { ClipTiming } from "@composer/desktop/shared/clip-timing";
import { renderBufferInWorker } from "./render-buffer-in-worker";
import type { RetimeInput } from "./retime-samples";

/** Render `buffer` with its hits moved, at the same length. */
export function retimeAudioBuffer(
  buffer: AudioBuffer,
  timing: ClipTiming,
): Promise<AudioBuffer> {
  return renderBufferInWorker<RetimeInput>(
    buffer,
    new Worker(new URL("./retime-samples.worker.ts", import.meta.url), {
      type: "module",
    }),
    { hits: timing.hits },
  );
}
