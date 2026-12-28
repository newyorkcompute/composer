"use client";

import { useState } from "react";
import type { UIMessage } from "ai";

import { Button } from "@composer/ui/components/button";
import type { UndoneRequests } from "@/hooks/useSongCheckpoints";
import { messageText } from "@/lib/agent/chat-retry";

const requestText = (request: UIMessage | undefined) =>
  (request && messageText(request)) || "Picture";

/** What going back took out of the song, and the way to return. */
export function ChatUndoneCard({
  undone: { messages, changes },
  disabled,
  onBringBack,
}: {
  undone: UndoneRequests;
  disabled?: boolean;
  /** Gets the request that the user went back to before. */
  onBringBack: (request: UIMessage) => void;
}) {
  const [isListOpen, setIsListOpen] = useState(false);
  const requests = messages.filter(({ role }) => role === "user");
  const request = requests[0];
  const count = requests.length === 1 ? "1 undone request" : `${requests.length} undone requests`;
  return (
    <section
      aria-label="Undone requests"
      className="grid gap-2 rounded-lg bg-popover p-3 text-xs text-muted-foreground"
    >
      <h3 className="text-sm font-medium text-pretty wrap-break-word text-foreground">
        You went back to before “{requestText(request)}”
      </h3>
      <p className="leading-5 whitespace-pre-line wrap-break-word">
        {changes.length > 0 ? changes.join("\n") : "Nothing in the song was different."}
      </p>
      {changes.length > 0 && <p>Edits you made yourself since then are undone too.</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={disabled} onClick={() => request && onBringBack(request)}>
          Bring it all back
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-expanded={isListOpen}
          onClick={() => setIsListOpen(!isListOpen)}
        >
          {isListOpen ? "Hide" : "Show"} {count}
        </Button>
      </div>
      {isListOpen && (
        <ul className="grid list-disc gap-1 ps-4 wrap-break-word">
          {requests.map((message) => (
            <li key={message.id}>{requestText(message)}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
