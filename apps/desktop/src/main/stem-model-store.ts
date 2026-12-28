import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { MusicCancelledError, MusicGenerationError } from "@composer/ai-music/errors";
import { STEM_MODEL_FILES, STEM_MODEL_REVISION } from "../shared/stem-model";
import { placeFile } from "./place-file";

const DOWNLOAD_ATTEMPTS = 3;
/** Together they fill a fast connection, which one after the other they don't. */
const PARALLEL_DOWNLOADS = 4;
const MODEL_BYTES = STEM_MODEL_FILES.reduce((sum, { bytes }) => sum + bytes, 0);
/** A connection that died, for example while the computer slept, sends nothing and no error. */
const STALL_MS = 20_000;

function isWhole(index: number, bytes: Uint8Array): boolean {
  return createHash("sha256").update(bytes).digest("hex") === STEM_MODEL_FILES[index]!.sha256;
}

/** Keeps the model that splits stems on this computer, and downloads what is missing. */
export class StemModelStore {
  private readonly directory: string;

  constructor(
    userDataDirectory: string,
    private readonly fetchUrl: typeof fetch = fetch,
  ) {
    this.directory = path.join(
      userDataDirectory,
      "models",
      `htdemucs-${STEM_MODEL_REVISION.slice(0, 8)}`,
    );
  }

  /** Whether splitting can start without a download. Damage is only found by `read`. */
  async isSaved(): Promise<boolean> {
    return (await this.missingFiles()).length === 0;
  }

  /** Downloads what is missing. Files that finished before a stop or a failure are kept. */
  async download(signal: AbortSignal, onProgress: (fraction: number) => void): Promise<void> {
    const missing = await this.missingFiles();
    const missingBytes = missing.reduce((sum, index) => sum + STEM_MODEL_FILES[index]!.bytes, 0);
    const received = new Map<number, number>();
    const failed = new AbortController();
    const anySignal = AbortSignal.any([signal, failed.signal]);

    const downloadNext = async (): Promise<void> => {
      for (let index = missing.shift(); index !== undefined; index = missing.shift()) {
        const file = index;
        await this.fetchWhole(file, anySignal, (bytes) => {
          received.set(file, bytes);
          const sum = [...received.values()].reduce((total, part) => total + part, 0);
          onProgress((MODEL_BYTES - missingBytes + sum) / MODEL_BYTES);
        });
      }
    };
    try {
      await Promise.all(Array.from({ length: PARALLEL_DOWNLOADS }, downloadNext));
    } catch (error) {
      failed.abort();
      throw error;
    }
  }

  async read(index: number, signal: AbortSignal): Promise<Uint8Array> {
    const saved = await readFile(this.filePath(index)).catch(() => null);
    return saved && isWhole(index, saved) ? saved : await this.fetchWhole(index, signal);
  }

  private filePath(index: number): string {
    return path.join(this.directory, STEM_MODEL_FILES[index]!.name);
  }

  private async missingFiles(): Promise<number[]> {
    const sizes = await Promise.all(
      STEM_MODEL_FILES.map((_, index) =>
        stat(this.filePath(index)).then(
          ({ size }) => size,
          () => null,
        ),
      ),
    );
    return [...sizes.keys()].filter((index) => sizes[index] !== STEM_MODEL_FILES[index]!.bytes);
  }

  private async fetchWhole(
    index: number,
    signal: AbortSignal,
    onBytes: (received: number) => void = () => undefined,
  ): Promise<Uint8Array> {
    for (let attempt = 0; attempt < DOWNLOAD_ATTEMPTS; attempt += 1) {
      const bytes = await this.fetchFile(STEM_MODEL_FILES[index]!.name, signal, onBytes);
      // A server in between can answer with an error page and still call it a success.
      if (!bytes || !isWhole(index, bytes)) continue;
      await mkdir(this.directory, { recursive: true });
      await placeFile(this.filePath(index), (temporaryPath) => writeFile(temporaryPath, bytes));
      return bytes;
    }
    throw new MusicGenerationError(
      "The stem model could not be downloaded. Check your internet connection, then try again.",
    );
  }

  private async fetchFile(
    name: string,
    signal: AbortSignal,
    onBytes: (received: number) => void,
  ): Promise<Uint8Array | null> {
    const stalled = new AbortController();
    const timer = setTimeout(() => stalled.abort(), STALL_MS);
    try {
      const response = await this.fetchUrl(
        `https://huggingface.co/monteslu/htdemucs-web-onnx/resolve/${STEM_MODEL_REVISION}/${name}`,
        { signal: AbortSignal.any([signal, stalled.signal]) },
      );
      if (!response.ok || !response.body) return null;
      const chunks: Uint8Array[] = [];
      let received = 0;
      for await (const chunk of response.body) {
        timer.refresh();
        chunks.push(chunk);
        received += chunk.length;
        onBytes(received);
      }
      return new Uint8Array(Buffer.concat(chunks));
    } catch {
      if (signal.aborted) throw new MusicCancelledError();
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
