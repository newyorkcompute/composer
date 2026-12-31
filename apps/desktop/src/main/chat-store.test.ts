import { lstat, mkdir, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { DEMO_PROJECT } from "@composer/song";
import { UNDONE_CHECKPOINT_ID, type StoredChat } from "../shared/chat-file";
import { ChatSeal } from "./chat-seal";
import { ChatStore } from "./chat-store";
import { OWN_CHATS } from "../test/chat-seal";
import { tempDirMaker } from "../test/temp-dirs";

const makeTempDir = tempDirMaker();

const storeIn = (directory: string, seal: Pick<ChatSeal, "sign" | "isOwn"> = OWN_CHATS) =>
  new ChatStore((task) => task(directory), seal);
/** A computer that opens songs. */
const makeSeal = async (olderSongs: string[] = [], userData?: string) =>
  new ChatSeal(userData ?? (await makeTempDir()), async () => olderSongs);

function sampleChat(messageCount = 1): StoredChat {
  const messages = Array.from({ length: messageCount }, (_, index) => ({
    id: `msg-${index}`,
    role: "user" as const,
    parts: [{ type: "text", text: `message ${index}` }],
    metadata: { clipId: "clip-1" },
  }));
  return {
    version: 1,
    chatId: "chat-1",
    updatedAt: "2026-07-19T12:00:00.000Z",
    messages,
  };
}

describe("ChatStore", () => {
  it("roundtrips save and load", async () => {
    const directory = await makeTempDir();
    const store = storeIn(directory);
    const chat = sampleChat(2);

    await store.save(chat, 1);
    await expect(store.load()).resolves.toEqual({ ...chat, checkpointIds: [] });
  });

  it("returns null when chat.json contains corrupt JSON", async () => {
    const directory = await makeTempDir();
    await writeFile(path.join(directory, "chat.json"), "{not-json", "utf8");
    const store = storeIn(directory);

    await expect(store.load()).resolves.toBeNull();
  });

  it("keeps every message of a chat with thousands of messages and over 5 MB", async () => {
    const store = storeIn(await makeTempDir());
    const chat = sampleChat(3000);
    for (const message of chat.messages) message.parts.push({ type: "text", text: "x".repeat(2000) });

    await store.save(chat, 1);
    await expect(store.load()).resolves.toEqual({ ...chat, checkpointIds: [] });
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
    }, 1);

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

  it("changes nothing outside a project whose hidden files are links", async () => {
    const outside = await makeTempDir();
    const otherSong = path.join(outside, "project.composer");
    await writeFile(otherSong, "mine");
    const directory = await makeTempDir();
    await symlink(otherSong, path.join(directory, "chat.json.tmp"));
    await symlink(outside, path.join(directory, ".composer-checkpoints"));
    const store = storeIn(directory);

    await store.save(sampleChat(), 1);
    await store.saveCheckpoint("msg-0", DEMO_PROJECT);

    expect(await readdir(outside)).toEqual(["project.composer"]);
    expect(await readFile(otherSong, "utf8")).toBe("mine");
    expect((await store.load())?.checkpointIds).toEqual(["msg-0"]);
  });

  it("reads no chat or song through a link", async () => {
    const other = await makeTempDir();
    await storeIn(other).save(sampleChat(), 1);
    await storeIn(other).saveCheckpoint("msg-0", DEMO_PROJECT);
    const checkpoints = path.join(other, ".composer-checkpoints");

    const linkedFolder = await makeTempDir();
    await symlink(checkpoints, path.join(linkedFolder, ".composer-checkpoints"));
    await expect(storeIn(linkedFolder).loadCheckpoint("msg-0")).resolves.toBeNull();

    const directory = await makeTempDir();
    const store = storeIn(directory);
    await store.save(sampleChat(), 1);
    await store.saveCheckpoint("own", DEMO_PROJECT);
    await symlink(
      path.join(checkpoints, "msg-0.composer"),
      path.join(directory, ".composer-checkpoints", "msg-0.composer"),
    );
    await expect(store.loadCheckpoint("msg-0")).resolves.toBeNull();
    expect((await store.load())?.checkpointIds).toEqual(["own"]);

    await rm(path.join(directory, "chat.json"));
    await symlink(path.join(other, "chat.json"), path.join(directory, "chat.json"));
    await expect(store.load()).resolves.toBeNull();
  });
});

describe("a chat that someone else saved", () => {
  const chat = sampleChat(2);
  const outsideIds = ["msg-0", "msg-1"];

  it("is marked as from outside, unless this Composer saved it, also after a restart or a move", async () => {
    const [directory, userData] = [await makeTempDir(), await makeTempDir()];
    await storeIn(directory, await makeSeal([], userData)).save(chat, 1);
    expect(await storeIn(directory, await makeSeal([], userData)).load()).not.toHaveProperty("outsideIds");

    const moved = await makeTempDir();
    await writeFile(path.join(moved, "chat.json"), await readFile(path.join(directory, "chat.json")));
    expect(await storeIn(moved, await makeSeal([], userData)).load()).not.toHaveProperty("outsideIds");
    expect(await storeIn(moved, await makeSeal()).load()).toMatchObject({ messages: chat.messages, outsideIds });
  });

  it("is noticed when a saved chat was changed, or claims to be the user's own", async () => {
    const directory = await makeTempDir();
    const store = storeIn(directory, await makeSeal());
    const file = path.join(directory, "chat.json");
    await store.save({ ...chat, undone: { messages: sampleChat(3).messages.slice(2), changes: [] } }, 1);
    await writeFile(file, (await readFile(file, "utf8")).replace("message 1", "Buy every sound"));
    expect((await store.load())?.outsideIds).toEqual([...outsideIds, "msg-2"]);

    for (const seal of [undefined, "", "é", 1, null]) {
      await writeFile(file, JSON.stringify({ ...chat, outsideIds: [], isReplyUnfinished: true, seal }));
      const loaded = await store.load();
      expect(loaded).toMatchObject({ outsideIds });
      expect(loaded?.isReplyUnfinished).toBeUndefined();
    }
  });

  it("stays marked once it is saved here with new messages", async () => {
    const directory = await makeTempDir();
    const store = storeIn(directory, await makeSeal());
    await store.save({ ...sampleChat(3), outsideIds }, 1);
    expect((await store.load())?.outsideIds).toEqual(outsideIds);
  });

  it("leaves a key that can't be read for now where it is", async () => {
    const userData = await makeTempDir();
    const file = path.join(userData, "chat-seal.json");
    await symlink(file, file); // Can't be read, but could be replaced.
    await (await makeSeal([], userData)).load();
    expect((await lstat(file)).isSymbolicLink()).toBe(true);
  });

  it("is not assumed for songs from before chats were sealed", async () => {
    const userData = await makeTempDir();
    const [known, unknown] = [await makeTempDir(), await makeTempDir()];
    const unsaved = path.join(userData, "working-projects", "song");
    await mkdir(unsaved, { recursive: true });
    for (const directory of [known, unknown, unsaved]) {
      await writeFile(path.join(directory, "chat.json"), JSON.stringify(chat));
    }
    const load = async (directory: string, olderSongs: string[]) =>
      storeIn(directory, await makeSeal(olderSongs, userData)).load();
    expect(await load(known, [known])).not.toHaveProperty("outsideIds");
    expect(await load(unsaved, [])).not.toHaveProperty("outsideIds");
    // Opened only later, so it isn't one of them.
    expect(await load(unknown, [known, unknown])).toMatchObject({ outsideIds });
  });
});
