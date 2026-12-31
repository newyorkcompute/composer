import type { UIMessage } from "ai";

/**
 * Where the current chat starts. Each new chat begins after one of `endIds`, the last messages of
 * the chats before it. Going back can take such a message out, and then that chat goes on.
 */
export const chatStartIndex = (messages: readonly UIMessage[], endIds: ReadonlySet<string>): number =>
  messages.findLastIndex(({ id }) => endIds.has(id)) + 1;
