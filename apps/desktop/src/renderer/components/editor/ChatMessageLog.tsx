"use client";

import type { ReactNode } from "react";
import type { UIMessage } from "ai";

import { Button } from "@/components/ui/button";
import {
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";

const SUGGESTIONS = [
  "Add four-on-the-floor drums",
  "Write a bass groove for bars 9–16",
  "Generate a dreamy synth pad audio layer",
  "Create an Intro and Drop section structure",
] as const;

interface ChatMessageLogProps {
  messages: UIMessage[];
  isBusy: boolean;
  showThinking: boolean;
  onSuggestionSelect: (suggestion: string) => void;
  renderUserMessage: (message: UIMessage) => ReactNode;
  renderAssistantMessage: (message: UIMessage) => ReactNode;
}

export function ChatMessageLog({
  messages,
  isBusy,
  showThinking,
  onSuggestionSelect,
  renderUserMessage,
  renderAssistantMessage,
}: ChatMessageLogProps) {
  return (
    <>
      <MessageScrollerViewport>
        <MessageScrollerContent
          className="gap-4 px-4 py-3"
          role="log"
          aria-live="polite"
        >
          {messages.length === 0 ? (
            <div className="flex min-h-full flex-col items-center justify-center gap-4 py-8 text-center">
              <div className="grid max-w-sm gap-1">
                <p className="text-sm font-medium">Composer</p>
                <p className="text-sm text-pretty text-muted-foreground">
                  Select bars, tracks, or clips, then describe what you want.
                </p>
              </div>
              <div className="flex max-w-full flex-wrap justify-center gap-2">
                {SUGGESTIONS.map((suggestion) => (
                  <Button
                    key={suggestion}
                    type="button"
                    variant="outline"
                    size="xs"
                    className="h-auto rounded-md px-2 py-1 text-xs font-normal text-muted-foreground"
                    disabled={isBusy}
                    onClick={() => onSuggestionSelect(suggestion)}
                  >
                    {suggestion}
                  </Button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((message) => {
              if (message.role === "user") {
                return (
                  <MessageScrollerItem key={message.id} messageId={message.id}>
                    {renderUserMessage(message)}
                  </MessageScrollerItem>
                );
              }

              if (message.role === "assistant") {
                return (
                  <MessageScrollerItem key={message.id} messageId={message.id}>
                    {renderAssistantMessage(message)}
                  </MessageScrollerItem>
                );
              }

              return null;
            })
          )}

          {showThinking && (
            <MessageScrollerItem>
              <p className="text-xs text-muted-foreground shimmer">Thinking…</p>
            </MessageScrollerItem>
          )}
        </MessageScrollerContent>
      </MessageScrollerViewport>
      <MessageScrollerButton />
    </>
  );
}
