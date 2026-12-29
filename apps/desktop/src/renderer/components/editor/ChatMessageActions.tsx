"use client";

import { useState } from "react";
import { Check, Copy, Pencil, RotateCcw } from "lucide-react";

import { MessageActions } from "@/components/ui/message";
import { ChatActionButton } from "./ChatActionButton";

const COPY_RESULT_MS = 2000;

const COPY_LABELS = { idle: "Copy", copied: "Copied", failed: "Couldn’t copy" };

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
    <ChatActionButton label={COPY_LABELS[result]} onClick={() => void copy()}>
      {result === "copied" ? <Check /> : <Copy />}
    </ChatActionButton>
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
  onEdit?: () => void;
  onRetry?: () => void;
}) {
  if (!text && !onRetry && !onEdit) return null;
  return (
    <MessageActions alwaysVisible={alwaysVisible}>
      {text && <CopyButton text={text} />}
      {onEdit && (
        <ChatActionButton label="Edit" disabled={disabled} onClick={onEdit}>
          <Pencil />
        </ChatActionButton>
      )}
      {onRetry && (
        <ChatActionButton label="Retry" disabled={disabled} onClick={onRetry}>
          <RotateCcw />
        </ChatActionButton>
      )}
    </MessageActions>
  );
}
