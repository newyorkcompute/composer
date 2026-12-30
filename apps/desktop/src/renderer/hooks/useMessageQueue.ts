import { useEffect, useEffectEvent, useState } from "react";

import type { ChatPicture } from "@composer/assistant/chat-pictures";
import type { AgentContextRef } from "@composer/assistant/chat-request";

/** Between two tools of one reply, the chat can look done for a moment. */
const PAUSE_MS = 250;

export interface QueuedMessage {
  id: string;
  text: string;
  pictures: readonly ChatPicture[];
  /** What was selected when it was written. The user can select something else before it is sent. */
  contextRefs: AgentContextRef[];
  /** The one clip it is about, whatever is selected. */
  clipId?: string;
  /** Where the playhead was then. */
  playheadBeat: number;
}

/** Messages written while the chat is busy. Each is sent once the one before it has its answer. */
export function useMessageQueue({
  songKey,
  isBusy,
  canContinue,
  send,
}: {
  /** The messages belong to this song, and are dropped when another opens. */
  songKey: string;
  isBusy: boolean;
  /** False after a reply that failed or asks the user something. */
  canContinue: boolean;
  send: (message: QueuedMessage) => void;
}) {
  const [queue, setQueue] = useState<{ songKey: string; messages: QueuedMessage[]; isHeld: boolean }>(
    { songKey, messages: [], isHeld: false },
  );
  if (queue.songKey !== songKey) setQueue({ songKey, messages: [], isHeld: false });

  const { messages, isHeld } = queue;
  const remove = (id: string) =>
    setQueue((now) => ({ ...now, messages: now.messages.filter((message) => message.id !== id) }));
  const sendNow = (message: QueuedMessage) => {
    remove(message.id);
    send(message);
  };

  const next = messages.at(0);
  const isNextReady = next !== undefined && !isBusy && !isHeld && canContinue;
  const sendNext = useEffectEvent(() => next && sendNow(next));
  useEffect(() => {
    if (!isNextReady) return;
    const timer = window.setTimeout(sendNext, PAUSE_MS);
    return () => window.clearTimeout(timer);
  }, [isNextReady]);

  return {
    messages,
    /** Whether the messages wait for the user, and not for a reply. */
    isPaused: messages.length > 0 && !isBusy && !isNextReady,
    add: (message: Omit<QueuedMessage, "id">) =>
      setQueue((now) => ({
        ...now,
        messages: [...now.messages, { ...message, id: crypto.randomUUID() }],
      })),
    remove,
    sendNow,
    /** Waits for the user, who stopped a reply or gave up on one. */
    hold: () => setQueue((now) => ({ ...now, isHeld: now.messages.length > 0 })),
    /** Goes on after the reply that starts now. */
    release: () => setQueue((now) => ({ ...now, isHeld: false })),
  };
}

export type MessageQueue = ReturnType<typeof useMessageQueue>;
