import { Button } from "@composer/ui/components/button";

export function ChatErrorBar({
  message,
  onRetry,
  onDismiss,
}: {
  /** Without one, nothing shows. */
  message: string | null | undefined;
  onRetry?: () => void;
  onDismiss: () => void;
}) {
  if (!message) return null;
  return (
    <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-2 text-xs text-destructive">
      <span className="min-w-0 flex-1">{message}</span>
      {onRetry && (
        <Button type="button" variant="outline" size="xs" onClick={onRetry}>
          Retry
        </Button>
      )}
      <Button type="button" variant="ghost" size="xs" onClick={onDismiss}>
        Dismiss
      </Button>
    </div>
  );
}
