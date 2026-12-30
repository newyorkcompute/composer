import { ArrowUp, Pencil, X } from "lucide-react";

import type { MessageQueue, QueuedMessage } from "@/hooks/useMessageQueue";
import { ChatActionButton } from "./ChatActionButton";

/** The messages that are sent after the reply being written. */
export function ChatQueue({
  queue: { messages, isPaused, remove, sendNow },
  canSend,
  onEdit,
}: {
  queue: MessageQueue;
  canSend: boolean;
  /** Puts a message back in the box. Missing while there is no box. */
  onEdit?: (message: QueuedMessage) => void;
}) {
  if (messages.length === 0) return null;
  return (
    <section
      aria-label="Up next"
      className="grid gap-1 rounded-lg bg-popover p-2 text-xs text-muted-foreground"
    >
      <h3 className="px-1 font-medium">{isPaused ? "Up next (paused)" : "Up next"}</h3>
      <ul className="grid max-h-32 overflow-y-auto">
        {messages.map((message) => (
          <li key={message.id} className="flex items-center gap-1 ps-1">
            <span className="min-w-0 flex-1 truncate text-sm text-foreground">
              {message.text || "Picture"}
            </span>
            {isPaused && (
              <ChatActionButton label="Send now" disabled={!canSend} onClick={() => sendNow(message)}>
                <ArrowUp />
              </ChatActionButton>
            )}
            {onEdit && (
              <ChatActionButton label="Edit message" onClick={() => onEdit(message)}>
                <Pencil />
              </ChatActionButton>
            )}
            <ChatActionButton label="Remove message" onClick={() => remove(message.id)}>
              <X />
            </ChatActionButton>
          </li>
        ))}
      </ul>
    </section>
  );
}
