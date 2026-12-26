"use client";

import { Square } from "lucide-react";

import { Button } from "@composer/ui/components/button";
import type { CompositionPlanOperationKind } from "@/hooks/useCompositionPlanGeneration";

export interface CompositionPlanEditorFooterProps {
  busyOperation: CompositionPlanOperationKind | null;
  validationValid: boolean;
  generationBlocked: boolean;
  onCancel: () => void;
  onGenerate: () => void;
}

export function CompositionPlanEditorFooter({
  busyOperation,
  validationValid,
  generationBlocked,
  onCancel,
  onGenerate,
}: CompositionPlanEditorFooterProps) {
  const isBusy = busyOperation != null;

  return (
    <footer className="editor-plan-editor-footer">
      {isBusy ? (
        <Button
          type="button"
          variant="destructive"
          size="sm"
          aria-label={
            busyOperation === "revise" ? "Stop plan revision" : "Stop generation"
          }
          onClick={onCancel}
        >
          <Square size={14} aria-hidden />
          Stop
        </Button>
      ) : (
        <Button
          type="button"
          size="sm"
          disabled={!validationValid || generationBlocked}
          onClick={onGenerate}
        >
          Generate audio
        </Button>
      )}
    </footer>
  );
}
