// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import type { UIMessage } from "ai";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { StoredChat } from "../../shared/chat-file";
import { NO_COST } from "../../shared/session-cost";
import { mockComposerApi } from "../../test/composer-api";
import { saveChatNow } from "@/lib/agent/chat-save";
import { CHAT_AUTOSAVE_WAIT_MS, useChatAutosave } from "./useChatAutosave";

const save = vi.fn<(chat: StoredChat, projectGeneration: number) => Promise<void>>(async () => undefined);
const message = (id: string, ...parts: unknown[]) =>
  ({ id, role: id.startsWith("user") ? "user" : "assistant", parts }) as UIMessage;
const tool = (toolCallId: string, state: string) => ({ type: "tool-writeMidi", toolCallId, state });
const request = message("user-1", { type: "text", text: "New drums" });

function open(first: Partial<Parameters<typeof useChatAutosave>[0]> = {}) {
  const props = {
    songKey: "1:song",
    isSongStored: true,
    projectGeneration: 1,
    chatId: "song",
    messages: [] as UIMessage[],
    undone: null as Parameters<typeof useChatAutosave>[0]["undone"],
    cost: NO_COST,
    isReplyUnfinished: true,
    outsideIds: new Set<string>(),
    chatEndIds: new Set<string>(),
    ...first,
  };
  const hook = renderHook(useChatAutosave, { initialProps: props });
  return (change: Partial<typeof props>) => hook.rerender(Object.assign(props, change));
}
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const saved = () => save.mock.lastCall?.[0];

beforeEach(() => {
  vi.useFakeTimers();
  save.mockClear();
  window.composer = mockComposerApi({ chat: { save } });
});
afterEach(() => vi.useRealTimers());

it("saves a request and its reply while the reply still comes in", async () => {
  const update = open({ messages: [request] });
  for (let words = 1; words <= 20; words += 1) {
    await wait(CHAT_AUTOSAVE_WAIT_MS / 10);
    update({ messages: [request, message("reply", { type: "text", text: "la ".repeat(words) })] });
  }
  expect(save).toHaveBeenCalledTimes(2);
  expect(saved()).toMatchObject({
    isReplyUnfinished: true,
    messages: [{ id: "user-1" }, { id: "reply" }],
  });

  update({ isReplyUnfinished: false });
  await wait(CHAT_AUTOSAVE_WAIT_MS);
  expect(saved()).not.toHaveProperty("isReplyUnfinished");
});

it("doesn't say that something was made until the song on disk has it", async () => {
  const update = open({ messages: [request] });
  await wait(CHAT_AUTOSAVE_WAIT_MS);
  const made = message("reply", tool("a", "output-available"), tool("b", "input-available"));
  update({ messages: [request, made], isSongStored: false });
  await wait(CHAT_AUTOSAVE_WAIT_MS * 5);
  expect(saved()?.messages[1]?.parts).toEqual([]);

  // The song is saved, and the next part is made before the chat was saved.
  update({ isSongStored: true });
  await wait(CHAT_AUTOSAVE_WAIT_MS / 2);
  update({ isSongStored: false, messages: [request, message("reply", tool("a", "output-available"), tool("b", "output-available"))] });
  await wait(CHAT_AUTOSAVE_WAIT_MS);
  expect(saved()?.messages[1]?.parts).toEqual([tool("a", "output-available")]);
});

it("saves a request at once, also while the song has changes that aren't on disk", async () => {
  const earlier = [message("user-0"), message("reply-0", tool("a", "output-available"))];
  // A song brought back after a crash is not on disk either, but the chat with it is.
  const update = open({ messages: earlier, isSongStored: false });
  await wait(CHAT_AUTOSAVE_WAIT_MS);
  expect(saved()?.messages).toEqual(earlier);

  const made = message("reply", tool("b", "output-available"));
  update({ messages: [...earlier, request, made], isSongStored: false });
  await wait(CHAT_AUTOSAVE_WAIT_MS);
  expect(saved()).toMatchObject({ isReplyUnfinished: true });
  expect(saved()?.messages).toEqual([...earlier, request, message("reply")]);
});

it("offers to go on with a reply that finished before the song with it was on disk", async () => {
  const update = open({ messages: [request] });
  const messages = [request, message("reply", tool("a", "output-available"))];
  update({ messages, isSongStored: false, isReplyUnfinished: false });
  await wait(CHAT_AUTOSAVE_WAIT_MS);
  expect(saved()).toMatchObject({ isReplyUnfinished: true, messages: [{ id: "user-1" }, { parts: [] }] });

  update({ isSongStored: true });
  await wait(CHAT_AUTOSAVE_WAIT_MS);
  expect(saved()?.messages).toEqual(messages);
  expect(saved()).not.toHaveProperty("isReplyUnfinished");

  // The user's own edits change the song too, but the reply is on disk.
  update({ isSongStored: false, cost: { ...NO_COST } });
  await wait(CHAT_AUTOSAVE_WAIT_MS);
  expect(saved()).not.toHaveProperty("isReplyUnfinished");
});

it("keeps every request sent while the song has changes that aren't on disk", async () => {
  const update = open({ messages: [request] });
  const more = [request, message("reply", tool("a", "output-available")), message("user-2"), message("reply-2"), message("user-3")];
  update({ messages: more, isSongStored: false });
  await wait(CHAT_AUTOSAVE_WAIT_MS);
  expect(saved()?.messages.map(({ id }) => id)).toEqual(["user-1", "reply", "user-2", "reply-2", "user-3"]);
  expect(saved()?.messages[1]?.parts).toEqual([]);
});

it("saves where chats end only together with their messages", async () => {
  const messages = [message("user-0"), message("reply-0"), request, message("reply")];
  const update = open({ messages, isReplyUnfinished: false });
  const undone = { messages: messages.slice(2), changes: [] };
  // Went back and started a new chat before the song was saved.
  const chatEndIds = new Set(["reply-0"]);
  update({ messages: messages.slice(0, 2), undone, chatEndIds, isSongStored: false });
  await wait(CHAT_AUTOSAVE_WAIT_MS);
  expect(saved()?.messages).toEqual(messages);
  expect(saved()).not.toHaveProperty("chatEndIds");

  update({ isSongStored: true });
  await wait(0);
  expect(saved()).toMatchObject({ chatEndIds: ["reply-0"], messages: messages.slice(0, 2) });
});

it("saves going back only together with the song from then", async () => {
  const messages = [message("user-0"), message("reply-0"), request, message("reply")];
  const update = open({ messages, isReplyUnfinished: false });
  const undone = { messages: messages.slice(2), changes: [] };
  update({ messages: messages.slice(0, 2), undone, isSongStored: false });
  await wait(CHAT_AUTOSAVE_WAIT_MS);
  expect(saved()?.messages).toEqual(messages);
  expect(saved()).not.toHaveProperty("undone");

  update({ isSongStored: true });
  await wait(0);
  expect(saved()).toMatchObject({ messages: messages.slice(0, 2), undone });

  // Bringing it back changes the song again, and a restart before it is on disk undoes that.
  update({ messages, undone: null, isSongStored: false });
  await wait(CHAT_AUTOSAVE_WAIT_MS);
  expect(saved()).toMatchObject({ messages: messages.slice(0, 2), undone });
  expect(saved()).not.toHaveProperty("isReplyUnfinished");
});

it("saves the whole reply right after the song, before the window closes", async () => {
  const update = open({ messages: [request] });
  const messages = [request, message("reply", tool("a", "output-available"))];
  update({ messages, isSongStored: false, isReplyUnfinished: false });
  await saveChatNow(false);
  expect(saved()).toMatchObject({ isReplyUnfinished: true, messages: [{ id: "user-1" }, { parts: [] }] });
  await saveChatNow(true);
  expect(saved()?.messages).toEqual(messages);
  expect(saved()).not.toHaveProperty("isReplyUnfinished");
});

it.each([true, false])("never saves a chat into the next song (reply unfinished: %s)", async (isReplyUnfinished) => {
  const update = open({ messages: [request], isReplyUnfinished });
  await wait(0);
  save.mockClear();
  update({ songKey: "2:song", isSongStored: false, isReplyUnfinished: false });
  await saveChatNow(true);
  update({ messages: [] });
  await wait(CHAT_AUTOSAVE_WAIT_MS * 5);
  expect(save).not.toHaveBeenCalled();
});
