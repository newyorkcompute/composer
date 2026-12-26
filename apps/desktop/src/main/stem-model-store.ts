import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { MusicCancelledError, MusicGenerationError } from "@composer/ai-music/errors";
import { STEM_MODEL_FILES, STEM_MODEL_REVISION } from "../shared/stem-model";
import { placeFile } from "./place-file";

const DOWNLOAD_ATTEMPTS = 3;
/** A connection that died, for example while the computer slept, sends nothing and no error. */
const STALL_MS = 20_000;

/** Keeps the model that splits stems on this computer, and downloads what is missing. */
export class StemModelStore {
  private readonly directory: string;

  constructor(
    userDataDirectory: string,
    private readonly fetchFile: typeof fetch = fetch,
  ) {
    this.directory = path.join(
      userDataDirectory,
      "models",
      `htdemucs-${STEM_MODEL_REVISION.slice(0, 8)}`,
    );
  }

  async read(index: number, signal: AbortSignal): Promise<Uint8Array> {
    const { name, sha256 } = STEM_MODEL_FILES[index]!;
    const filePath = path.join(this.directory, name);
    const isWhole = (bytes: Uint8Array) =>
      createHash("sha256").update(bytes).digest("hex") === sha256;

    const saved = await readFile(filePath).catch(() => null);
    if (saved && isWhole(saved)) return saved;

    for (let attempt = 0; attempt < DOWNLOAD_ATTEMPTS; attempt += 1) {
      const bytes = await this.download(name, signal);
      // A server in between can answer with an error page and still call it a success.
      if (!bytes || !isWhole(bytes)) continue;
      await mkdir(this.directory, { recursive: true });
      await placeFile(filePath, (temporaryPath) => writeFile(temporaryPath, bytes));
      return bytes;
    }
    throw new MusicGenerationError(
      "The stem model could not be downloaded. Check your internet connection, then try again.",
    );
  }

  private async download(name: string, signal: AbortSignal): Promise<Uint8Array | null> {
    const stalled = new AbortController();
    const timer = setTimeout(() => stalled.abort(), STALL_MS);
    try {
      const response = await this.fetchFile(
        `https://huggingface.co/monteslu/htdemucs-web-onnx/resolve/${STEM_MODEL_REVISION}/${name}`,
        { signal: AbortSignal.any([signal, stalled.signal]) },
      );
      if (!response.ok || !response.body) return null;
      const chunks: Uint8Array[] = [];
      for await (const chunk of response.body) {
        timer.refresh();
        chunks.push(chunk);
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
