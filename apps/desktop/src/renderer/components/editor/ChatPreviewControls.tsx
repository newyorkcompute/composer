"use client";

import { Check, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { PreviewTransaction } from "@/lib/project";

interface ChatPreviewControlsProps {
  preview: PreviewTransaction;
  isBusy: boolean;
  actionError?: string | null;
  onSelectTake: (takeId: string) => void;
  onApply: () => void;
  onReject: () => void | Promise<void>;
}

export function ChatPreviewControls({
  preview,
  isBusy,
  actionError,
  onSelectTake,
  onApply,
  onReject,
}: ChatPreviewControlsProps) {
  const activeTake = preview.takes.find((take) => take.id === preview.activeTakeId);

  return (
    <div className="editor-preview-controls">
      <div className="editor-preview-header">
        <span>Preview</span>
        <strong>{activeTake?.name ?? "Take"}</strong>
      </div>
      <div className="mb-3 flex gap-1">
        {preview.takes.map((take, index) => (
          <Button
            key={take.id}
            type="button"
            variant={take.id === preview.activeTakeId ? "default" : "outline"}
            size="icon-sm"
            onClick={() => onSelectTake(take.id)}
            aria-pressed={take.id === preview.activeTakeId}
            title={take.name}
            disabled={isBusy}
          >
            {String.fromCharCode(65 + index)}
          </Button>
        ))}
      </div>
      {activeTake?.description && (
        <p className="mb-2 text-xs text-muted-foreground">
          {activeTake.description}
        </p>
      )}
      {actionError ? (
        <p className="mb-2 text-xs text-destructive" role="alert">
          {actionError}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={onApply} disabled={isBusy}>
          <Check size={14} />
          Apply
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void onReject()}
          disabled={isBusy}
        >
          <X size={14} />
          Reject
        </Button>
      </div>
    </div>
  );
}
