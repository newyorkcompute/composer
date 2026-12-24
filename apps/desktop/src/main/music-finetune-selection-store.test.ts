import { chmod, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  MIN_FINETUNE_STRENGTH,
  MUSIC_FINETUNE_SELECTION_FILENAME,
} from "@composer/desktop/shared/music-finetune-constants";
import { MusicFinetuneSelectionStore } from "./music-finetune-selection-store";

describe("MusicFinetuneSelectionStore", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
  });

  async function createStore() {
    const dir = await mkdtemp(path.join(os.tmpdir(), "composer-finetune-selection-"));
    tempDirs.push(dir);
    return new MusicFinetuneSelectionStore(dir);
  }

  it("clamps legacy stored strength 0 on read", async () => {
    const store = await createStore();
    const filePath = path.join(tempDirs.at(-1)!, MUSIC_FINETUNE_SELECTION_FILENAME);
    await writeFile(
      filePath,
      JSON.stringify({
        version: 1,
        selection: { finetuneId: "ft_legacy", strength: 0 },
      }),
      "utf8",
    );

    expect(await store.get()).toEqual({
      finetuneId: "ft_legacy",
      strength: MIN_FINETUNE_STRENGTH,
    });
  });

  it("rejects new writes below the provider minimum", async () => {
    const store = await createStore();
    await expect(
      store.set({ finetuneId: "ft_123", strength: 0 }),
    ).rejects.toThrow();
  });

  it("persists selection atomically", async () => {
    const store = await createStore();
    await store.set({ finetuneId: "ft_123", strength: 0.8 });
    expect(await store.get()).toEqual({ finetuneId: "ft_123", strength: 0.8 });
  });

  it("recovers from corrupt files by returning null", async () => {
    const store = await createStore();
    const filePath = path.join(tempDirs.at(-1)!, MUSIC_FINETUNE_SELECTION_FILENAME);
    await writeFile(filePath, "{not-json", "utf8");
    expect(await store.get()).toBeNull();
  });

  it("serializes concurrent writes", async () => {
    const store = await createStore();
    await Promise.all([
      store.set({ finetuneId: "ft_a", strength: 0.2 }),
      store.set({ finetuneId: "ft_b", strength: 0.8 }),
    ]);
    const selection = await store.get();
    expect(selection?.finetuneId === "ft_a" || selection?.finetuneId === "ft_b").toBe(
      true,
    );
    const raw = await readFile(
      path.join(tempDirs.at(-1)!, MUSIC_FINETUNE_SELECTION_FILENAME),
      "utf8",
    );
    expect(raw).toContain('"finetuneId"');
  });

  it("reads via no-follow handle and ignores symlinked selection files", async () => {
    const store = await createStore();
    const dir = tempDirs.at(-1)!;
    const realFile = path.join(dir, "real-selection.json");
    await writeFile(
      realFile,
      JSON.stringify({
        version: 1,
        selection: { finetuneId: "ft_symlink", strength: 0.5 },
      }),
      "utf8",
    );
    const selectionPath = path.join(dir, MUSIC_FINETUNE_SELECTION_FILENAME);
    await symlink(realFile, selectionPath);
    expect(await store.get()).toBeNull();
  });

  // Root ignores file permissions, so this can only run as a normal user.
  it.skipIf(process.getuid?.() === 0)("continues accepting writes after a failed queued write", async () => {
    const store = await createStore();
    const dir = tempDirs.at(-1)!;
    await store.set({ finetuneId: "ft_seed", strength: 0.1 });

    await chmod(dir, 0o500);
    await expect(
      store.set({ finetuneId: "ft_fail", strength: 0.2 }),
    ).rejects.toThrow();

    await chmod(dir, 0o700);
    await store.set({ finetuneId: "ft_ok", strength: 0.3 });
    expect(await store.get()).toEqual({ finetuneId: "ft_ok", strength: 0.3 });
  });
});
