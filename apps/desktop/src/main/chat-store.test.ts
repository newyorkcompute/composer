import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { DEMO_PROJECT } from "../renderer/lib/project";
import { UNDONE_CHECKPOINT_ID, type StoredChat } from "../shared/chat-file";
import { ChatStore } from "./chat-store";

const storeIn = (directory: string) => new ChatStore((task) => task(directory));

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
    const store = storeIn(directory);
    const chat = sampleChat(2);

    await expect(store.save(chat)).resolves.toBe(true);
    await expect(store.load()).resolves.toEqual({ ...chat, checkpointIds: [] });
  });

  it("returns null when chat.json contains corrupt JSON", async () => {
    const directory = await makeTempDir();
    await writeFile(path.join(directory, "chat.json"), "{not-json", "utf8");
    const store = storeIn(directory);

    await expect(store.load()).resolves.toBeNull();
  });

  it("rejects saves with more than 500 messages", async () => {
    const directory = await makeTempDir();
    const store = storeIn(directory);

    await expect(store.save(sampleChat(501))).resolves.toBe(false);
    await expect(store.load()).resolves.toBeNull();
  });

  it("returns null before a chat was saved", async () => {
    await expect(storeIn(await makeTempDir()).load()).resolves.toBeNull();
  });

  it("keeps the song from before the last 50 requests, undone ones included", async () => {
    const directory = await makeTempDir();
    const store = storeIn(directory);
    const { messages } = sampleChat(52);
    const ids = messages.map(({ id }) => id);
    for (const id of [...ids, "forgotten", UNDONE_CHECKPOINT_ID]) {
      await store.saveCheckpoint(id, { ...DEMO_PROJECT, name: id });
    }
    await store.save({
      ...sampleChat(),
      messages: messages.slice(0, 40),
      undone: { messages: messages.slice(40), changes: ["Tempo 120 → 90 BPM"] },
    });

    const loaded = await store.load();
    expect(loaded?.checkpointIds.sort()).toEqual([...ids.slice(2), UNDONE_CHECKPOINT_ID].sort());
    expect(loaded?.undone?.changes).toEqual(["Tempo 120 → 90 BPM"]);
    await expect(store.loadCheckpoint(ids[2])).resolves.toMatchObject({ name: ids[2] });
    await expect(store.loadCheckpoint(ids[0])).resolves.toBeNull();
  });

  it("reads a damaged song state as missing", async () => {
    const directory = await makeTempDir();
    const store = storeIn(directory);
    await store.saveCheckpoint("m1", DEMO_PROJECT);
    const [name] = await readdir(path.join(directory, ".composer-checkpoints"));
    await writeFile(path.join(directory, ".composer-checkpoints", name), "{");
    await expect(store.loadCheckpoint("m1")).resolves.toBeNull();
  });
});
