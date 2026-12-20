import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { MusicProviderSelectionStore } from "./music-provider-selection-store";

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

describe("MusicProviderSelectionStore", () => {
  it("defaults to ElevenLabs and persists Lyria", async () => {
    const directory = await mkdtemp(
      path.join(os.tmpdir(), "composer-music-provider-"),
    );
    tempDirs.push(directory);
    const store = new MusicProviderSelectionStore(directory);
    await expect(store.get()).resolves.toBe("elevenlabs");
    await store.set("lyria");
    await expect(store.get()).resolves.toBe("lyria");
  });
});
