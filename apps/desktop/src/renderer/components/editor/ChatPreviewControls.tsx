"use client";

import { Check, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { PreviewTransaction } from "@composer/song";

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
      {preview.takes.length > 1 ? (
        <div
          className="editor-preview-takes mb-3 flex flex-wrap gap-1"
          role="group"
          aria-label="Preview takes"
        >
          {preview.takes.map((take) => (
            <Button
              key={take.id}
              type="button"
              variant={take.id === preview.activeTakeId ? "default" : "outline"}
              size="sm"
              onClick={() => onSelectTake(take.id)}
              aria-pressed={take.id === preview.activeTakeId}
              aria-label={`Select ${take.name} take`}
              disabled={isBusy}
            >
              {take.name}
            </Button>
          ))}
        </div>
      ) : null}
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
