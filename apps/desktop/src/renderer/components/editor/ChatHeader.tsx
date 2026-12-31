"use client";

import { SquarePen, X } from "lucide-react";

import { Button } from "@composer/ui/components/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@composer/ui/components/tooltip";

export function ChatHeader({
  canStart,
  isBusy,
  onNewChat,
  onClose,
}: {
  /** Whether the user can write to a new chat. */
  canStart: boolean;
  isBusy: boolean;
  /** Undefined while the chat is empty. */
  onNewChat?: () => void;
  onClose?: () => void;
}) {
  return (
    <header className="editor-composer-header">
      <h2 className="truncate text-sm font-medium">Composer</h2>
      {canStart && onNewChat && (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="shrink-0"
                disabled={isBusy}
                focusableWhenDisabled
                onClick={onNewChat}
                aria-label="New chat"
              />
            }
          >
            <SquarePen size={14} />
          </TooltipTrigger>
          <TooltipContent>New chat</TooltipContent>
        </Tooltip>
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
