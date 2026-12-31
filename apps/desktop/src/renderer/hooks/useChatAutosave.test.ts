// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import type { UIMessage } from "ai";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { StoredChat } from "../../shared/chat-file";
import { NO_COST } from "../../shared/session-cost";
import { mockComposerApi } from "../../test/composer-api";
import { CHAT_AUTOSAVE_WAIT_MS, useChatAutosave } from "./useChatAutosave";

const save = vi.fn<(chat: StoredChat) => Promise<void>>(async () => undefined);
const message = (id: string, ...parts: unknown[]) =>
  ({ id, role: id.startsWith("user") ? "user" : "assistant", parts }) as UIMessage;
const tool = (toolCallId: string, state: string) => ({ type: "tool-addLayer", toolCallId, state });
const request = message("user-1", { type: "text", text: "New drums" });

function open(first: Partial<Parameters<typeof useChatAutosave>[0]> = {}) {
  const props = {
    songKey: "1:song",
    isSongStored: true,
    chatId: "song",
    messages: [] as UIMessage[],
    undone: null,
    cost: NO_COST,
    isReplyUnfinished: true,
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
  expect(saved()?.messages).toHaveLength(1);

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
  expect(saved()?.messages.map(({ id }) => id)).toEqual(["user-0", "reply-0", "user-1"]);
});

it("offers to go on with a reply that finished before the song with it was on disk", async () => {
  const update = open({ messages: [request] });
  const messages = [request, message("reply", tool("a", "output-available"))];
  update({ messages, isSongStored: false, isReplyUnfinished: false });
  await wait(CHAT_AUTOSAVE_WAIT_MS);
  expect(saved()).toMatchObject({ isReplyUnfinished: true, messages: [{ id: "user-1" }] });

  update({ isSongStored: true });
  await wait(CHAT_AUTOSAVE_WAIT_MS);
  expect(saved()?.messages).toHaveLength(2);
  expect(saved()).not.toHaveProperty("isReplyUnfinished");

  // The user's own edits change the song too, but the reply is on disk.
  update({ isSongStored: false, cost: { ...NO_COST } });
  await wait(CHAT_AUTOSAVE_WAIT_MS);
  expect(saved()).not.toHaveProperty("isReplyUnfinished");
});

it("never saves a chat into the next song", async () => {
  const update = open({ messages: [request] });
  update({ songKey: "2:song" });
  update({ messages: [] });
  await wait(CHAT_AUTOSAVE_WAIT_MS * 5);
  expect(save).not.toHaveBeenCalled();
});
