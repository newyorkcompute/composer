import { useEffect, useRef } from "react";
import type { UIMessage } from "ai";

import type { StoredChat } from "../../shared/chat-file";
import { hasCost, type SessionCost } from "../../shared/session-cost";
import type { UndoneRequests } from "@/hooks/useSongCheckpoints";
import { withoutUnfinishedTools } from "@/lib/agent/chat-retry";

export const CHAT_AUTOSAVE_WAIT_MS = 1000;

interface ChatToSave {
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

/** Adds the request that the user sent since, but not what was made for it. */
function withNewRequest(stored: UIMessage[], messages: UIMessage[]): UIMessage[] {
  const request = messages.findLast(({ role }) => role === "user");
  return !request || stored.some(({ id }) => id === request.id) ? stored : [...stored, request];
}

/** Whether the saved chat lacks some of the latest reply, which a restart then cuts off. */
function isReplyHeldBack(stored: UIMessage[], messages: UIMessage[]): boolean {
  const latest = messages.at(-1);
  return latest?.role === "assistant" && !stored.includes(latest);
}

/**
 * Saves the chat in the project's folder within a second of a change, also while a reply comes in,
 * so that a restart doesn't lose it.
 */
export function useChatAutosave({
  songKey,
  isSongStored,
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
  /** The messages from when the song was last on disk. A chat that was just opened comes from there too. */
  const storedMessagesRef = useRef<UIMessage[] | null>(null);
  const waitingRef = useRef<{ chat: ChatToSave; timer: number } | null>(null);

  useEffect(
    () => () => {
      window.clearTimeout(waitingRef.current?.timer);
      waitingRef.current = null;
      storedMessagesRef.current = null;
    },
    [songKey],
  );

  // react-doctor-disable-next-line react-doctor/effect-needs-cleanup -- the effect above stops the timer: here, every word of a reply would put off the save
  useEffect(() => {
    if (messages.length === 0 && !undone && !hasCost(cost)) {
      window.clearTimeout(waitingRef.current?.timer);
      waitingRef.current = null;
      storedMessagesRef.current = null;
      return;
    }
    const stored = isSongStored ? messages : (storedMessagesRef.current ?? messages);
    storedMessagesRef.current = stored;
    const chat = {
      chatId,
      messages: withNewRequest(stored, messages),
      undone,
      cost,
      isReplyUnfinished: isReplyUnfinished || isReplyHeldBack(stored, messages),
    };
    // A reply changes the chat all the time, so a change must not put off the save.
    if (waitingRef.current) {
      waitingRef.current.chat = chat;
      return;
    }
    const timer = window.setTimeout(() => {
      const latest = waitingRef.current?.chat ?? chat;
      waitingRef.current = null;
      void window.composer.chat.save(toStoredChat(latest)).catch(console.error);
    }, CHAT_AUTOSAVE_WAIT_MS);
    waitingRef.current = { chat, timer };
  }, [chatId, cost, isReplyUnfinished, isSongStored, messages, undone]);
}
