import type { ReactNode } from "react";

import { Button } from "@composer/ui/components/button";
import { cn } from "@composer/ui/lib/utils";

export function ChatErrorBar({
  message,
  action,
  onRetry,
  retryLabel = "Retry",
  onDismiss,
}: {
  /** Without one, nothing shows. */
  message: string | null | undefined;
  /** A button for what solves it. */
  action?: ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
  onDismiss: () => void;
}) {
  if (!message) return null;
  return (
    <div
      className={cn(
        "flex items-center justify-end gap-2 border-t border-border px-4 py-2 text-xs text-danger",
        action && "flex-wrap",
      )}
    >
      <span className={cn("min-w-0 flex-1", action && "basis-full")}>{message}</span>
      {action}
      {onRetry && (
        <Button type="button" variant="outline" size="xs" onClick={onRetry}>
          {retryLabel}
        </Button>
      )}
      <Button type="button" variant="ghost" size="xs" onClick={onDismiss}>
        Dismiss
      </Button>
    </div>
  );
}
