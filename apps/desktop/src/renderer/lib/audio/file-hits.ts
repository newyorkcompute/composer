import { findSoundStart } from "@composer/listen/sound-start";
import { runWorker } from "@/lib/music/run-worker";
import { assetByteCache } from "./asset-byte-cache";
import { decodeMono } from "./decode-mono";
import type { FindHitsInput } from "./find-hits.worker";

export interface FileHits {
  /** Where each hit starts, in seconds. */
  hits: number[];
  /** Where the sound begins, in seconds, or null if the file is silent. */
  soundStartSeconds: number | null;
  fileSeconds: number;
}

const MAX_CACHED_FILES = 32;
const cache = new Map<string, Promise<FileHits>>();

/** Every hit in a project's audio file. The file is only searched once. */
export function findFileHits(assetPath: string): Promise<FileHits> {
  const key = JSON.stringify([assetByteCache.getNamespace(), assetPath]);
  const cached = cache.get(key);
  if (cached) return cached;
  const [oldest] = cache.keys();
  if (oldest !== undefined && cache.size >= MAX_CACHED_FILES) cache.delete(oldest);
  const found = searchFile(assetPath);
  cache.set(key, found);
  // A file that could not be read may be there the next time.
  found.catch(() => cache.delete(key));
  return found;
}

async function searchFile(assetPath: string): Promise<FileHits> {
  const { mono, sampleRate, durationSeconds } = await decodeMono(assetPath);
  const soundStartSeconds = findSoundStart(mono, sampleRate);
  // The decoded file may share its memory with the browser, so the worker gets a copy.
  const samples = mono.slice();
  const hits = await runWorker<FindHitsInput, number[]>(
    new Worker(new URL("./find-hits.worker.ts", import.meta.url), { type: "module" }),
    { mono: samples, sampleRate },
    [samples.buffer],
  );
  return { hits, soundStartSeconds, fileSeconds: durationSeconds };
}
