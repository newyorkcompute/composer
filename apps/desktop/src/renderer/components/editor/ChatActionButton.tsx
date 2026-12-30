"use client";

import type { ReactNode } from "react";

import { Button } from "@composer/ui/components/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@composer/ui/components/tooltip";

/** A small icon button beside a chat message. */
export function ChatActionButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="quiet"
            size="icon-xs"
            aria-label={label}
            disabled={disabled}
            focusableWhenDisabled
            onClick={onClick}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
