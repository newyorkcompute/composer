import { useState } from "react";
import type { UIMessage } from "ai";

/**
 * The last request, if it was sent while the chat was open. Undefined after a chat was loaded,
 * or shortened by going back.
 */
export function useSentRequestId(messages: readonly UIMessage[]): string | undefined {
  const lastId = messages.findLast(({ role }) => role === "user")?.id;
  const [known, setKnown] = useState<{ lastId?: string; sentId?: string }>({ lastId });
  if (known.lastId === lastId) return known.sentId;

  const isSent =
    known.lastId === undefined
      ? messages.length === 1
      : messages.some(({ id }) => id === known.lastId);
  const sentId = isSent ? lastId : undefined;
  setKnown({ lastId, sentId });
  return sentId;
}
