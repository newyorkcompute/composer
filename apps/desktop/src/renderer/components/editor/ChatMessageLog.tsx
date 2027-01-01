"use client";

import { useLayoutEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";
import type { UIMessage } from "ai";

import type { Project } from "@composer/song";
import { Button } from "@composer/ui/components/button";
import { cn } from "@composer/ui/lib/utils";
import { Marker, MarkerContent } from "@/components/ui/marker";
import {
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerViewport,
  useMessageScroller,
} from "@/components/ui/message-scroller";
import { useSentRequestId } from "@/hooks/useSentRequestId";
import { chatSuggestions, isSongEmpty } from "@/lib/agent/chat-suggestions";
import { resolveTrackHeaderAccentColor } from "@/lib/editor/track-accent-color";
import { flyToBubble, glideFrom, type TypedText } from "@/lib/ui/send-motion";

interface ChatMessageLogProps {
  messages: UIMessage[];
  /** The last message of each chat before the current one. */
  chatEndIds?: ReadonlySet<string>;
  /** Set while messages from before this chat are hidden. */
  onShowEarlier?: () => void;
  /** Without a message box, the log suggests nothing to ask for. */
  canAsk?: boolean;
  song: Pick<Project, "tracks" | "sections" | "timeSignature">;
  isBusy: boolean;
  showThinking: boolean;
  /** Shown after the last message. */
  footer?: ReactNode;
  /** Where the words of the message being sent were typed. */
  typedText?: RefObject<TypedText | null>;
  /** Puts it in the message box, to be changed or sent. */
  onSuggestionSelect: (suggestion: string) => void;
  renderUserMessage: (message: UIMessage) => ReactNode;
  renderAssistantMessage: (message: UIMessage) => ReactNode;
}

export function ChatMessageLog({
  messages,
  chatEndIds,
  onShowEarlier,
  canAsk = true,
  song,
  isBusy,
  showThinking,
  footer,
  typedText,
  onSuggestionSelect,
  renderUserMessage,
  renderAssistantMessage,
}: ChatMessageLogProps) {
  const { scrollToEnd } = useMessageScroller();
  const lastRequestIndex = messages.findLastIndex(({ role }) => role === "user");
  const lastRequestId = messages[lastRequestIndex]?.id;
  const sentRequestId = useSentRequestId(messages, isBusy);
  const contentRef = useRef<HTMLDivElement>(null);
  // The scroller puts a message that was just sent at the top, so that its reply fills the space
  // below and moves nothing. Any other change of messages, as when another song opens, ends at the end.
  useLayoutEffect(() => {
    if (!lastRequestId || lastRequestId !== sentRequestId) {
      scrollToEnd();
      return;
    }
    const item = contentRef.current?.querySelector<HTMLElement>(
      `[data-message-id="${CSS.escape(lastRequestId)}"]`,
    );
    if (!item) return;
    const finishGlide = glideFrom(item);
    // The scroller moves in a microtask that was queued before this one.
    queueMicrotask(() => {
      finishGlide();
      flyToBubble(item, typedText?.current ?? null);
    });
  }, [lastRequestId, sentRequestId, scrollToEnd, typedText]);

  const showEarlierButton = onShowEarlier && (
    <Button
      type="button"
      variant="quiet"
      size="xs"
      className="justify-self-center"
      disabled={isBusy}
      onClick={onShowEarlier}
    >
      Show earlier messages
    </Button>
  );

  /** Below the last message and part of its row, so that only messages are rows of the log. */
  const ending = (
    <>
      {footer}
      {showThinking && (
        // As close to a reply as its next line will be. If it took more room, the log would jump back.
        <p
          className={cn(
            "editor-chat-thinking text-xs text-muted-foreground",
            messages.at(-1)?.role === "assistant" && "-mt-2",
          )}
        >
          <span className="shimmer">Thinking…</span>
        </p>
      )}
    </>
  );

  return (
    <>
      <MessageScrollerViewport>
        <MessageScrollerContent
          ref={contentRef}
          inset
          role="log"
          aria-live="polite"
        >
          {messages.length === 0 && !footer && canAsk ? (
            <div className="flex min-h-full flex-col justify-center gap-4 py-8">
              <div className="grid gap-1">
                <p className="text-base font-medium">
                  {isSongEmpty(song) ? "What do you hear?" : "What’s next?"}
                </p>
                <p className="text-sm text-pretty text-muted-foreground">
                  Pick one and change it, or write your own.
                </p>
              </div>
              <ul className="grid gap-1.5">
                {chatSuggestions(song).map(({ text, track }) => (
                  <li key={text}>
                    <Button
                      type="button"
                      variant="secondary"
                      size="row"
                      disabled={isBusy}
                      onClick={() => onSuggestionSelect(text)}
                    >
                      {track && (
                        <span
                          aria-hidden
                          className="h-4 w-1 shrink-0 rounded-full bg-(--suggestion-track)"
                          style={{ "--suggestion-track": resolveTrackHeaderAccentColor(track) } as CSSProperties}
                        />
                      )}
                      {text}
                    </Button>
                  </li>
                ))}
              </ul>
              {showEarlierButton}
            </div>
          ) : (
            <>
              {messages.map((message, index) => (
                <MessageScrollerItem
                  key={message.id}
                  messageId={message.id}
                  scrollAnchor={message.id === sentRequestId}
                  isDrawn={index >= lastRequestIndex}
                >
                  <div className="grid gap-4">
                    {index === 0 && showEarlierButton}
                    {index > 0 && chatEndIds?.has(messages[index - 1].id) && (
                      <Marker variant="separator" caption>
                        <MarkerContent>New chat</MarkerContent>
                      </Marker>
                    )}
                    {message.role === "user"
                      ? renderUserMessage(message)
                      : renderAssistantMessage(message)}
                    {index === messages.length - 1 && ending}
                  </div>
                </MessageScrollerItem>
              ))}
              {messages.length === 0 && (
                <MessageScrollerItem>
                  <div className="grid gap-4">
                    {showEarlierButton}
                    {ending}
                  </div>
                </MessageScrollerItem>
              )}
            </>
          )}
        </MessageScrollerContent>
      </MessageScrollerViewport>
      <MessageScrollerButton />
    </>
  );
}
