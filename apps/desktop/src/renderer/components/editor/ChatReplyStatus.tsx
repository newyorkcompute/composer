import { LoaderCircle, WifiOff } from "lucide-react";

import { Button } from "@composer/ui/components/button";
import { cn } from "@composer/ui/lib/utils";
import type { ChatConnection } from "@/hooks/useConnectionRetry";
import { ChatPaymentError, ChatStepLimitError } from "@/lib/agent/ipc-transport";
import { AccountPageButton } from "./AccountPageButton";
import { ChatErrorBar } from "./ChatErrorBar";

const NOTES: Record<Exclude<ChatConnection, "ok">, string> = {
  offline: "You’re offline. You can keep working on your song.",
  waiting: "You’re offline. Composer will answer when you’re back.",
  retrying: "Connection lost. Trying again…",
};

/** Why the last reply failed, or quietly that the chat has no connection. */
export function ChatReplyStatus({
  connection,
  error,
  onRetry,
  onDismiss,
}: {
  connection: ChatConnection;
  error: Error | undefined;
  onRetry?: () => void;
  /** Also gives up on a reply that waits for the connection. */
  onDismiss: () => void;
}) {
  // It goes on by itself, so there is nothing to do about the error.
  const isReplyWaiting = Boolean(error) && (connection === "waiting" || connection === "retrying");
  const Icon = connection === "retrying" ? LoaderCircle : WifiOff;
  return (
    // Stays on the page, so that screen readers notice what appears in it.
    <div role="status">
      {error && !isReplyWaiting && (
        <ChatErrorBar
          message={error.message}
          action={error instanceof ChatPaymentError && <AccountPageButton size="xs" />}
          onRetry={onRetry}
          retryLabel={error instanceof ChatStepLimitError ? "Continue" : undefined}
          onDismiss={onDismiss}
        />
      )}
        {connection !== "ok" && (
          <div className="flex items-center gap-2 border-t border-border px-4 py-2 text-xs text-muted-foreground">
            <Icon
              aria-hidden
              className={cn("size-3.5 shrink-0", connection === "retrying" && "animate-spin")}
            />
            <span className="min-w-0 flex-1 text-pretty">{NOTES[connection]}</span>
            {isReplyWaiting && (
              <Button type="button" variant="ghost" size="xs" onClick={onDismiss}>
                Cancel
              </Button>
            )}
          </div>
        )}
    </div>
  );
}
