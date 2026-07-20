import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { StoredChat } from "../shared/chat-file";
import { ChatStore } from "./chat-store";

const tempDirectories: string[] = [];

function sampleChat(messageCount = 1): StoredChat {
  const messages = Array.from({ length: messageCount }, (_, index) => ({
    id: `msg-${index}`,
    role: "user" as const,
    parts: [{ type: "text", text: `message ${index}` }],
  }));
  return {
    version: 1,
    chatId: "chat-1",
    updatedAt: "2026-07-19T12:00:00.000Z",
    messages,
  };
}

async function makeTempDir(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "composer-chat-store-"));
  tempDirectories.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(
    tempDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

describe("ChatStore", () => {
  it("roundtrips save and load", async () => {
    const directory = await makeTempDir();
    const store = new ChatStore(() => directory);
    const chat = sampleChat(2);

    await expect(store.save(chat)).resolves.toBe(true);
    await expect(store.load()).resolves.toEqual(chat);
  });

  it("returns null when there is no project directory", async () => {
    const store = new ChatStore(() => null);

    await expect(store.load()).resolves.toBeNull();
  });

  it("returns null when chat.json contains corrupt JSON", async () => {
    const directory = await makeTempDir();
    await writeFile(path.join(directory, "chat.json"), "{not-json", "utf8");
    const store = new ChatStore(() => directory);

    await expect(store.load()).resolves.toBeNull();
  });

  it("returns false when saving without a project directory", async () => {
    const store = new ChatStore(() => null);

    await expect(store.save(sampleChat())).resolves.toBe(false);
  });

  it("rejects saves with more than 500 messages", async () => {
    const directory = await makeTempDir();
    const store = new ChatStore(() => directory);

    await expect(store.save(sampleChat(501))).resolves.toBe(false);
    await expect(store.load()).resolves.toBeNull();
  });
});
