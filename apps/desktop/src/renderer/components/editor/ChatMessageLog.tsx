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
import { ComposerLogo } from "./ComposerLogo";

const SUGGESTIONS = [
  "Make a dreamy synth pad",
  "Add four-on-the-floor drums",
  "Add a bassline",
  "Create an Intro and Drop section structure",
] as const;

interface ChatMessageLogProps {
  messages: UIMessage[];
  isBusy: boolean;
  showThinking: boolean;
  /** Shown after the last message. */
  footer?: ReactNode;
  onSuggestionSelect: (suggestion: string) => void;
  renderUserMessage: (message: UIMessage) => ReactNode;
  renderAssistantMessage: (message: UIMessage) => ReactNode;
}

export function ChatMessageLog({
  messages,
  isBusy,
  showThinking,
  footer,
  onSuggestionSelect,
  renderUserMessage,
  renderAssistantMessage,
}: ChatMessageLogProps) {
  return (
    <>
      <MessageScrollerViewport>
        <MessageScrollerContent
          inset
          role="log"
          aria-live="polite"
        >
          {messages.length === 0 && !footer ? (
            <div className="flex min-h-full flex-col items-center justify-center gap-4 py-8 text-center">
              <ComposerLogo className="size-14" />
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
                    variant="suggestion"
                    size="chip"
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

          {footer && <MessageScrollerItem>{footer}</MessageScrollerItem>}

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
