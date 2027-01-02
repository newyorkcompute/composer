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
import { useMusicProviderSelection } from "@/hooks/useMusicProviderSelection";
import { useSentRequestId } from "@/hooks/useSentRequestId";
import { chatStartIndex } from "@/lib/agent/fresh-start";
import { chatSuggestions, isSongEmpty } from "@/lib/agent/chat-suggestions";
import { resolveTrackHeaderAccentColor } from "@/lib/editor/track-accent-color";
import { flyToBubble, glideFrom, type TypedText } from "@/lib/ui/send-motion";
import { WorkingLine } from "./WorkingLine";

interface ChatMessageLogProps {
  messages: UIMessage[];
  /** The last message before each fresh start. */
  chatEndIds?: ReadonlySet<string>;
  /** Takes back the last fresh start. */
  onUndoFreshStart?: () => void;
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

/** Messages that the model doesn't get are dimmer. */
const UNUSED = "text-muted-foreground [&_[data-slot=bubble-content]]:text-muted-foreground";

const NO_IDS: ReadonlySet<string> = new Set();

/** Where the user started fresh. Only the last one decides what the model gets, so only that can be taken back. */
function FreshStart({ disabled, onUndo }: { disabled: boolean; onUndo?: () => void }) {
  return (
    <div className="grid justify-items-center gap-1 text-xs">
      <Marker variant="separator" caption>
        <MarkerContent>
          <span className="font-medium text-foreground">Fresh start</span>
        </MarkerContent>
      </Marker>
      {onUndo && (
        <>
          <p className="text-muted-foreground">Composer doesn’t use the messages above.</p>
          <Button type="button" variant="ghost" size="xs" disabled={disabled} onClick={onUndo}>
            Use them again
          </Button>
        </>
      )}
    </div>
  );
}

function Suggestions({
  song,
  disabled,
  onSelect,
}: {
  song: ChatMessageLogProps["song"];
  disabled: boolean;
  onSelect: (suggestion: string) => void;
}) {
  const canSing = useMusicProviderSelection().activeProviderId !== "codex";
  return (
    <div className="grid gap-4">
      <div className="grid gap-1">
        <p className="text-base font-medium">
          {isSongEmpty(song) ? "What do you hear?" : "What’s next?"}
        </p>
        <p className="text-sm text-pretty text-muted-foreground">
          Pick one and change it, or write your own.
        </p>
      </div>
      <ul className="grid gap-1.5">
        {chatSuggestions(song, { canSing }).map(({ text, track }) => (
          <li key={text}>
            <Button
              type="button"
              variant="secondary"
              size="row"
              disabled={disabled}
              onClick={() => onSelect(text)}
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
    </div>
  );
}

export function ChatMessageLog({
  messages,
  chatEndIds = NO_IDS,
  onUndoFreshStart,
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
  const start = chatStartIndex(messages, chatEndIds);
  const freshAfterId = messages[start - 1]?.id;
  const lastRequestIndex = messages.findLastIndex(({ role }) => role === "user");
  const lastRequestId = messages[lastRequestIndex]?.id;
  const sentRequestId = useSentRequestId(messages, isBusy);
  const contentRef = useRef<HTMLDivElement>(null);
  const shownFreshAfterIdRef = useRef(freshAfterId);
  // The scroller puts a message that was just sent at the top, so that its reply fills the space
  // below and moves nothing. Any other change of messages, as when another song opens, ends at the end.
  useLayoutEffect(() => {
    const hasNewStart = shownFreshAfterIdRef.current !== freshAfterId;
    shownFreshAfterIdRef.current = freshAfterId;
    if (hasNewStart || !lastRequestId || lastRequestId !== sentRequestId) {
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
  }, [freshAfterId, lastRequestId, sentRequestId, scrollToEnd, typedText]);

  const canSuggest = start === messages.length && !footer && canAsk;
  const suggestions = <Suggestions song={song} disabled={isBusy} onSelect={onSuggestionSelect} />;

  /** Below the last message and part of its row, so that only messages are rows of the log. */
  const ending = (
    <>
      {footer}
      {showThinking && (
        // As close to a reply as its next line will be. If it took more room, the log would jump back.
        <div
          className={cn(
            "editor-chat-thinking",
            messages.at(-1)?.role === "assistant" && "-mt-2.5",
          )}
        >
          <WorkingLine label="Thinking…" />
        </div>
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
          {messages.length === 0 && canSuggest ? (
            <div className="flex min-h-full flex-col justify-center py-8">{suggestions}</div>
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
                    <div className={cn("min-w-0", index < start && UNUSED)}>
                      {message.role === "user"
                        ? renderUserMessage(message)
                        : renderAssistantMessage(message)}
                    </div>
                    {chatEndIds.has(message.id) && (
                      <FreshStart disabled={isBusy} onUndo={index === start - 1 ? onUndoFreshStart : undefined} />
                    )}
                    {index === messages.length - 1 && (
                      <>
                        {canSuggest && suggestions}
                        {ending}
                      </>
                    )}
                  </div>
                </MessageScrollerItem>
              ))}
              {messages.length === 0 && (
                <MessageScrollerItem>
                  <div className="grid gap-4">{ending}</div>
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
