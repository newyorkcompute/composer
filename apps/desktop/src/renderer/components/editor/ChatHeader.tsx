"use client";

import { X } from "lucide-react";

import { Button } from "@composer/ui/components/button";

export function ChatHeader({
  canStart,
  isBusy,
  onStartFresh,
  onClose,
}: {
  /** Whether the user can write a message. */
  canStart: boolean;
  isBusy: boolean;
  /** Undefined while there is nothing to leave behind. */
  onStartFresh?: () => void;
  onClose?: () => void;
}) {
  return (
    <header className="editor-composer-header">
      <h2 className="truncate text-sm font-medium">Composer</h2>
      {canStart && onStartFresh && (
        <Button
          type="button"
          variant="quiet"
          size="sm"
          className="shrink-0"
          disabled={isBusy}
          focusableWhenDisabled
          onClick={onStartFresh}
        >
          Start fresh
        </Button>
      )}
      {onClose && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="shrink-0"
          onClick={onClose}
          aria-label="Hide Composer"
        >
          <X size={14} />
        </Button>
      )}
    </header>
  );
}
