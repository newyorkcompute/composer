import type { UIMessage } from "ai";

/**
 * Where the messages start that the model gets. Each fresh start comes after one of `endIds`. Going
 * back can take such a message out, and then the messages before it count again.
 */
export const chatStartIndex = (messages: readonly UIMessage[], endIds: ReadonlySet<string>): number =>
  messages.findLastIndex(({ id }) => endIds.has(id)) + 1;
