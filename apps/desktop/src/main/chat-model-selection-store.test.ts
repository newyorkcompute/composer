import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ChatModelSelectionStore } from "./chat-model-selection-store";

describe("ChatModelSelectionStore", () => {
  let directory: string;
  beforeEach(async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), "composer-chat-model-"));
  });
  afterEach(() => rm(directory, { recursive: true, force: true }));

  it("has no choice until one is saved", async () => {
    const store = new ChatModelSelectionStore(path.join(directory, "new", "chat.json"));
    await expect(store.get()).resolves.toBeUndefined();
    const choice = { providerId: "anthropic", modelId: "claude-opus-5-6", effort: "high" } as const;
    await store.set(choice);
    await expect(store.get()).resolves.toEqual(choice);
  });

  it.each([
    ["a provider saved before models could be picked", "gemini", { providerId: "gemini" }],
    ["a provider it does not know", "gone", undefined],
  ])("reads %s", async (_, activeProviderId, expected) => {
    const file = path.join(directory, "old.json");
    await writeFile(file, JSON.stringify({ version: 1, activeProviderId }));
    await expect(new ChatModelSelectionStore(file).get()).resolves.toEqual(expected);
  });

  it("keeps the model when it does not know the effort", async () => {
    const file = path.join(directory, "newer.json");
    await writeFile(
      file,
      JSON.stringify({ activeProviderId: "openai", modelId: "gpt-6-luna", effort: "gone" }),
    );
    await expect(new ChatModelSelectionStore(file).get()).resolves.toEqual({
      providerId: "openai",
      modelId: "gpt-6-luna",
    });
  });
});
