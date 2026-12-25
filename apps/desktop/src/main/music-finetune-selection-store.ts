import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  mkdir,
  open,
  rename,
  rm,
  type FileHandle,
} from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

import {
  MUSIC_FINETUNE_SELECTION_FILENAME,
  MUSIC_FINETUNE_SELECTION_VERSION,
} from "@composer/desktop/shared/music-finetune-constants";
import {
  musicFinetuneSelectionSchema,
  storedMusicFinetuneSelectionSchema,
  type MusicFinetuneSelection,
} from "@composer/desktop/shared/music-finetune-schema";

const storedSelectionDocumentSchema = z.object({
  version: z.literal(MUSIC_FINETUNE_SELECTION_VERSION),
  selection: storedMusicFinetuneSelectionSchema,
});

function selectionFilePath(userDataDirectory: string): string {
  return path.join(userDataDirectory, MUSIC_FINETUNE_SELECTION_FILENAME);
}

function parseStoredSelection(rawContents: string): MusicFinetuneSelection | null {
  let document: unknown;
  try {
    document = JSON.parse(rawContents);
  } catch {
    return null;
  }
  return storedSelectionDocumentSchema.safeParse(document).data?.selection ?? null;
}

export class MusicFinetuneSelectionStore {
  private readonly filePath: string;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(private readonly userDataDirectory: string) {
    this.filePath = selectionFilePath(userDataDirectory);
  }

  async get(): Promise<MusicFinetuneSelection | null> {
    let handle: FileHandle;
    try {
      handle = await open(
        this.filePath,
        constants.O_RDONLY | constants.O_NOFOLLOW,
      );
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (code === "ELOOP" || code === "EMLINK" || code === "ENOENT") {
        return null;
      }
      throw error;
    }

    try {
      return parseStoredSelection(await handle.readFile("utf8"));
    } finally {
      await handle.close().catch(() => undefined);
    }
  }

  async set(selection: MusicFinetuneSelection | null): Promise<void> {
    const validated =
      selection === null
        ? null
        : musicFinetuneSelectionSchema.parse(selection);
    const document = {
      version: MUSIC_FINETUNE_SELECTION_VERSION,
      selection: validated,
    };
    await this.enqueueWrite(JSON.stringify(document, null, 2));
  }

  async clear(): Promise<void> {
    await this.set(null);
  }

  private enqueueWrite(contents: string): Promise<void> {
    const writePromise = this.writeChain
      .catch(() => undefined)
      .then(() => this.atomicWrite(contents));
    this.writeChain = writePromise.catch(() => undefined);
    return writePromise;
  }

  private async atomicWrite(contents: string): Promise<void> {
    await mkdir(this.userDataDirectory, { recursive: true });
    const temporaryPath = `${this.filePath}.tmp-${randomUUID()}`;
    let temporaryHandle: FileHandle | null = null;
    let temporaryCreated = false;

    try {
      temporaryHandle = await open(
        temporaryPath,
        constants.O_WRONLY |
          constants.O_CREAT |
          constants.O_EXCL |
          constants.O_NOFOLLOW,
        0o600,
      );
      temporaryCreated = true;
      await temporaryHandle.writeFile(contents, "utf8");
      await temporaryHandle.close();
      temporaryHandle = null;
      await rename(temporaryPath, this.filePath);
      temporaryCreated = false;
    } finally {
      await temporaryHandle?.close().catch(() => undefined);
      if (temporaryCreated) {
        await rm(temporaryPath, { force: true }).catch(() => undefined);
      }
    }
  }
}
