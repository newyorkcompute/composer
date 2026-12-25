import { useSyncExternalStore } from "react";

import {
  getComposerChatBusy,
  subscribeComposerChatBusy,
} from "@/lib/preview/composer-chat-activity";

/** Whether a chat turn or an MCP tool call is still working on the song. */
export function useComposerBusy(): boolean {
  return useSyncExternalStore(subscribeComposerChatBusy, getComposerChatBusy);
}
