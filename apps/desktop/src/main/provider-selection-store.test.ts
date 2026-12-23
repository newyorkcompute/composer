import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { musicProviderIdSchema } from "@composer/desktop/shared/music-provider-settings";
import { ProviderSelectionStore } from "./provider-selection-store";

describe("ProviderSelectionStore", () => {
  let directory: string;
  let filePath: string;

  beforeEach(async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), "composer-provider-"));
    filePath = path.join(directory, "nested", "selection.json");
  });
  afterEach(() => rm(directory, { recursive: true, force: true }));

  it("has no choice until one is saved", async () => {
    const store = new ProviderSelectionStore(filePath, musicProviderIdSchema);
    await expect(store.get()).resolves.toBeUndefined();
    await store.set("lyria");
    await expect(store.get()).resolves.toBe("lyria");
  });

  it("ignores a provider it does not know", async () => {
    const file = path.join(directory, "old.json");
    await writeFile(file, JSON.stringify({ version: 1, activeProviderId: "gone" }));
    await expect(
      new ProviderSelectionStore(file, musicProviderIdSchema).get(),
    ).resolves.toBeUndefined();
  });
});
