import { useState } from "react";
import type { UIMessage } from "ai";

/**
 * The last request, if it was sent while the chat was open. Undefined after a chat was loaded,
 * shortened by going back or brought back, all of which happen only between replies.
 */
export function useSentRequestId(
  messages: readonly UIMessage[],
  isBusy: boolean,
): string | undefined {
  const lastId = messages.findLast(({ role }) => role === "user")?.id;
  const [known, setKnown] = useState<{ lastId?: string; sentId?: string }>({ lastId });
  if (known.lastId === lastId) return known.sentId;

  const sentId = isBusy ? lastId : undefined;
  setKnown({ lastId, sentId });
  return sentId;
}
