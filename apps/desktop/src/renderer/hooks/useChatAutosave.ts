import { useCallback, useEffect, useRef } from "react";
import type { UIMessage } from "ai";

import type { StoredChat } from "../../shared/chat-file";
import { hasCost, type SessionCost } from "../../shared/session-cost";
import type { UndoneRequests } from "@/hooks/useSongCheckpoints";
import { finishedToolCalls, withoutLostTools } from "@/lib/agent/chat-retry";
import { setChatSave } from "@/lib/agent/chat-save";

export const CHAT_AUTOSAVE_WAIT_MS = 1000;

interface ChatToSave {
  projectGeneration: number;
  chatId: string;
  messages: UIMessage[];
  undone: UndoneRequests | null;
  cost: SessionCost;
  isReplyUnfinished: boolean;
  /** The messages that came with the song from somewhere else. */
  outsideIds: ReadonlySet<string>;
  /** The last message of each chat before the current one. */
  chatEndIds: ReadonlySet<string>;
}

const toStoredChat = ({ chatId, messages, undone, cost, isReplyUnfinished, outsideIds, chatEndIds }: ChatToSave): StoredChat => ({
  version: 1,
  chatId,
  updatedAt: new Date().toISOString(),
  messages: messages as StoredChat["messages"],
  ...(undone && { undone: undone as StoredChat["undone"] }),
  ...(hasCost(cost) && { cost }),
  ...(isReplyUnfinished && { isReplyUnfinished }),
  ...(outsideIds.size > 0 && { outsideIds: [...outsideIds] }),
  ...(chatEndIds.size > 0 && { chatEndIds: [...chatEndIds] }),
});

type StoredMessages = Pick<ChatToSave, "messages" | "undone" | "chatEndIds"> & {
  /** The tool calls whose results the song on disk has. */
  calls: ReadonlySet<string>;
};

/** Adds the requests that the user sent since, but not what was made for them. */
function withNewRequests({ messages: stored, undone }: StoredMessages, messages: UIMessage[]): UIMessage[] {
  const storedIds = new Set([...stored, ...(undone?.messages ?? [])].map(({ id }) => id));
  return [...stored, ...messages.filter(({ id, role }) => role === "user" && !storedIds.has(id))];
}

/** Whether the saved chat lacks some of what the latest reply made, which a restart then cuts off. */
function isReplyHeldBack({ calls, undone }: StoredMessages, messages: UIMessage[]): boolean {
  const latest = messages.at(-1);
  if (latest?.role !== "assistant" || undone?.messages.some(({ id }) => id === latest.id)) return false;
  return [...finishedToolCalls([latest])].some((id) => !calls.has(id));
}

/**
 * Saves the chat in the project's folder when a reply ends, and every second while one comes in,
 * so that a restart doesn't lose it.
 */
export function useChatAutosave({
  songKey,
  isSongStored,
  projectGeneration,
  chatId,
  messages,
  undone,
  cost,
  isReplyUnfinished,
  outsideIds,
  chatEndIds,
}: ChatToSave & {
  /** Changes when another song opens. */
  songKey: string;
  /**
   * Whether the song on disk has all that the chat made. A restart loses the rest, so the saved
   * chat leaves it out.
   */
  isSongStored: boolean;
}): void {
  /** The chat from when the song was last on disk. A chat that was just opened comes from there too. */
  const storedRef = useRef<StoredMessages | null>(null);
  const latestRef = useRef<ChatToSave | null>(null);
  const timerRef = useRef<number | undefined>(undefined);
  const seenRef = useRef({ songKey, messages });

  const forget = useCallback(() => {
    window.clearTimeout(timerRef.current);
    timerRef.current = undefined;
    storedRef.current = null;
    latestRef.current = null;
  }, []);

  /** The latest chat, without what the song on disk lacks. */
  const readChat = useCallback((isStored: boolean): ChatToSave | null => {
    const latest = latestRef.current;
    if (!latest) return null;
    if (isStored || !storedRef.current) {
      storedRef.current = { ...latest, calls: finishedToolCalls(latest.messages) };
    }
    const stored = storedRef.current;
    const ids = new Set(latest.messages.map(({ id }) => id));
    // The song on disk is still the one from before going back, or from before bringing that back,
    // so its chat stays with it.
    const isOtherSong =
      stored.messages.some(({ id }) => !ids.has(id)) ||
      (stored.undone?.messages.some(({ id }) => ids.has(id)) ?? false);
    return {
      ...latest,
      messages: withoutLostTools(
        isOtherSong ? withNewRequests(stored, latest.messages) : latest.messages,
        (id) => stored.calls.has(id),
      ),
      undone: isOtherSong ? stored.undone : latest.undone,
      chatEndIds: isOtherSong ? stored.chatEndIds : latest.chatEndIds,
      isReplyUnfinished: latest.isReplyUnfinished || isReplyHeldBack(stored, latest.messages),
    };
  }, []);

  const save = useCallback(async (chat: ChatToSave | null) => {
    window.clearTimeout(timerRef.current);
    timerRef.current = undefined;
    if (!chat) return;
    try {
      await window.composer.chat.save(toStoredChat(chat), chat.projectGeneration);
    } catch (error) {
      console.error("Could not save the chat:", error);
    }
  }, []);

  useEffect(() => forget, [forget, songKey]);
  useEffect(() => setChatSave((isStored) => save(readChat(isStored))), [readChat, save]);

  // react-doctor-disable-next-line react-doctor/effect-needs-cleanup -- the effect above stops the timer: here, every word of a reply would put off the save
  useEffect(() => {
    const seen = seenRef.current;
    // Right after another song opens, these are still the last song's messages.
    if (seen.songKey !== songKey && seen.messages === messages) return;
    seenRef.current = { songKey, messages };
    if (messages.length === 0 && !undone && !hasCost(cost)) {
      forget();
      return;
    }
    latestRef.current = { projectGeneration, chatId, messages, undone, cost, isReplyUnfinished, outsideIds, chatEndIds };
    const chat = readChat(isSongStored);
    if (!chat?.isReplyUnfinished) {
      void save(chat);
      return;
    }
    // A reply changes the chat all the time, so a change must not put off the save.
    if (timerRef.current === undefined) {
      timerRef.current = window.setTimeout(() => void save(readChat(false)), CHAT_AUTOSAVE_WAIT_MS);
    }
  }, [chatEndIds, chatId, cost, forget, isReplyUnfinished, isSongStored, messages, outsideIds, projectGeneration, readChat, save, songKey, undone]);
}
