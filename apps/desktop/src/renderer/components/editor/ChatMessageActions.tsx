"use client";

import { useState, type ReactNode } from "react";
import { Check, Copy, Pencil, RotateCcw } from "lucide-react";

import { Button } from "@composer/ui/components/button";
import { MessageActions } from "@/components/ui/message";
import { Tooltip, TooltipContent, TooltipTrigger } from "@composer/ui/components/tooltip";

const COPY_RESULT_MS = 2000;

const COPY_LABELS = { idle: "Copy", copied: "Copied", failed: "Couldn’t copy" };

function ActionButton({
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

function CopyButton({ text }: { text: string }) {
  const [result, setResult] = useState<keyof typeof COPY_LABELS>("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setResult("copied");
    } catch {
      setResult("failed");
    }
    setTimeout(() => setResult("idle"), COPY_RESULT_MS);
  };
  return (
    <ActionButton label={COPY_LABELS[result]} onClick={() => void copy()}>
      {result === "copied" ? <Check /> : <Copy />}
    </ActionButton>
  );
}

/** What the user can do with one message. Leaves out what doesn't apply to it. */
export function ChatMessageActions({
  text,
  disabled,
  alwaysVisible,
  onEdit,
  onRetry,
}: {
  text: string;
  disabled?: boolean;
  /** Otherwise they show while the message is pointed at or focused. */
  alwaysVisible?: boolean;
  onEdit?: (text: string) => void;
  onRetry?: () => void;
}) {
  if (!text && !onRetry) return null;
  return (
    <MessageActions alwaysVisible={alwaysVisible}>
      {text && <CopyButton text={text} />}
      {onEdit && (
        <ActionButton label="Edit" disabled={disabled} onClick={() => onEdit(text)}>
          <Pencil />
        </ActionButton>
      )}
      {onRetry && (
        <ActionButton label="Retry" disabled={disabled} onClick={onRetry}>
          <RotateCcw />
        </ActionButton>
      )}
    </MessageActions>
  );
}
