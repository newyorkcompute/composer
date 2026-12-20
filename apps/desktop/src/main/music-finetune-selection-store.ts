import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  access,
  mkdir,
  open,
  rename,
  rm,
  type FileHandle,
} from "node:fs/promises";
import path from "node:path";

import {
  MUSIC_FINETUNE_SELECTION_FILENAME,
  MUSIC_FINETUNE_SELECTION_VERSION,
} from "@composer/desktop/shared/music-finetune-constants";
import {
  musicFinetuneSelectionSchema,
  storedMusicFinetuneSelectionSchema,
  type MusicFinetuneSelection,
} from "@composer/desktop/shared/music-finetune-schema";

type StoredSelectionDocument = {
  version: number;
  selection: MusicFinetuneSelection | null;
};

function selectionFilePath(userDataDirectory: string): string {
  return path.join(userDataDirectory, MUSIC_FINETUNE_SELECTION_FILENAME);
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

function parseStoredSelectionDocument(
  rawContents: string,
): StoredSelectionDocument {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawContents);
  } catch {
    return {
      version: MUSIC_FINETUNE_SELECTION_VERSION,
      selection: null,
    };
  }

  if (typeof parsed !== "object" || parsed === null) {
    return {
      version: MUSIC_FINETUNE_SELECTION_VERSION,
      selection: null,
    };
  }

  const document = parsed as Partial<StoredSelectionDocument>;
  if (document.version !== MUSIC_FINETUNE_SELECTION_VERSION) {
    return {
      version: MUSIC_FINETUNE_SELECTION_VERSION,
      selection: null,
    };
  }

  if (document.selection === null || document.selection === undefined) {
    return {
      version: MUSIC_FINETUNE_SELECTION_VERSION,
      selection: null,
    };
  }

  const selectionResult = storedMusicFinetuneSelectionSchema.safeParse(
    document.selection,
  );
  return {
    version: MUSIC_FINETUNE_SELECTION_VERSION,
    selection: selectionResult.success ? selectionResult.data : null,
  };
}

export class MusicFinetuneSelectionStore {
  private readonly filePath: string;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(private readonly userDataDirectory: string) {
    this.filePath = selectionFilePath(userDataDirectory);
  }

  async get(): Promise<MusicFinetuneSelection | null> {
    if (!(await fileExists(this.filePath))) {
      return null;
    }

    let handle: FileHandle;
    try {
      handle = await open(
        this.filePath,
        constants.O_RDONLY | constants.O_NOFOLLOW,
      );
    } catch (error) {
      const code =
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        typeof error.code === "string"
          ? error.code
          : undefined;
      if (code === "ELOOP" || code === "EMLINK" || code === "ENOENT") {
        return null;
      }
      throw error;
    }

    try {
      const rawContents = await handle.readFile("utf8");
      return parseStoredSelectionDocument(rawContents).selection;
    } finally {
      await handle.close().catch(() => undefined);
    }
  }

  async set(selection: MusicFinetuneSelection | null): Promise<void> {
    const validated =
      selection === null
        ? null
        : musicFinetuneSelectionSchema.parse(selection);
    const document: StoredSelectionDocument = {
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
