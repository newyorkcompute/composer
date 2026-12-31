import { useCallback, useEffect, useRef } from "react";
import type { UIMessage } from "ai";

import type { StoredChat } from "../../shared/chat-file";
import { hasCost, type SessionCost } from "../../shared/session-cost";
import type { UndoneRequests } from "@/hooks/useSongCheckpoints";
import { withoutUnfinishedTools } from "@/lib/agent/chat-retry";
import { setChatSave } from "@/lib/agent/chat-save";

export const CHAT_AUTOSAVE_WAIT_MS = 1000;

interface ChatToSave {
  projectGeneration: number;
  chatId: string;
  messages: UIMessage[];
  undone: UndoneRequests | null;
  cost: SessionCost;
  isReplyUnfinished: boolean;
}

const toStoredChat = ({ chatId, messages, undone, cost, isReplyUnfinished }: ChatToSave): StoredChat => ({
  version: 1,
  chatId,
  updatedAt: new Date().toISOString(),
  messages: withoutUnfinishedTools(messages) as StoredChat["messages"],
  ...(undone && { undone: undone as StoredChat["undone"] }),
  ...(hasCost(cost) && { cost }),
  ...(isReplyUnfinished && { isReplyUnfinished }),
});

type StoredMessages = Pick<ChatToSave, "messages" | "undone">;

/** Adds the requests that the user sent since, but not what was made for them. */
function withNewRequests({ messages: stored, undone }: StoredMessages, messages: UIMessage[]): UIMessage[] {
  const storedIds = new Set([...stored, ...(undone?.messages ?? [])].map(({ id }) => id));
  return [...stored, ...messages.filter(({ id, role }) => role === "user" && !storedIds.has(id))];
}

/** Whether the saved chat lacks some of the latest reply, which a restart then cuts off. */
function isReplyHeldBack({ messages: stored, undone }: StoredMessages, messages: UIMessage[]): boolean {
  const latest = messages.at(-1);
  return latest?.role === "assistant" && !stored.includes(latest) && !undone?.messages.some(({ id }) => id === latest.id);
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
}: ChatToSave & {
  /** Changes when another song opens. */
  songKey: string;
  /**
   * Whether the song on disk has all that the chat made. A restart loses the rest, so the saved
   * chat must not say that it is there.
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
    if (isStored || !storedRef.current) storedRef.current = latest;
    const stored = storedRef.current;
    return {
      ...latest,
      messages: withNewRequests(stored, latest.messages),
      undone: stored.undone,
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
    latestRef.current = { projectGeneration, chatId, messages, undone, cost, isReplyUnfinished };
    const chat = readChat(isSongStored);
    if (!chat?.isReplyUnfinished) {
      void save(chat);
      return;
    }
    // A reply changes the chat all the time, so a change must not put off the save.
    if (timerRef.current === undefined) {
      timerRef.current = window.setTimeout(() => void save(readChat(false)), CHAT_AUTOSAVE_WAIT_MS);
    }
  }, [chatId, cost, forget, isReplyUnfinished, isSongStored, messages, projectGeneration, readChat, save, songKey, undone]);
}
