"use client";

import { Sparkles } from "lucide-react";

import { Button } from "@composer/ui/components/button";
import { Textarea } from "@composer/ui/components/textarea";
import type { CompositionPlanGenerationFailure } from "@/lib/music/composition-plan-generation";
import type { CompositionPlanOperationKind } from "@/hooks/useCompositionPlanGeneration";

export interface CompositionPlanRevisePanelProps {
  revisePrompt: string;
  busyOperation: CompositionPlanOperationKind | null;
  generationBlocked: boolean;
  validationValid: boolean;
  reviseFailure: string | null;
  providerFailure: CompositionPlanGenerationFailure | null;
  onRevisePromptChange: (value: string) => void;
  onRevise: () => void;
  onDismissReviseFailure: () => void;
  onApplyProviderSuggestion: () => void;
  onDismissProviderFailure: () => void;
}

export function CompositionPlanRevisePanel({
  revisePrompt,
  busyOperation,
  generationBlocked,
  validationValid,
  reviseFailure,
  providerFailure,
  onRevisePromptChange,
  onRevise,
  onDismissReviseFailure,
  onApplyProviderSuggestion,
  onDismissProviderFailure,
}: CompositionPlanRevisePanelProps) {
  const isBusy = busyOperation != null;

  return (
    <>
      <div className="editor-plan-revise">
        <label className="editor-plan-field">
          <span>Revise with AI</span>
          <Textarea
            value={revisePrompt}
            rows={2}
            placeholder="Describe how to adjust the plan…"
            aria-label="AI revision prompt"
            disabled={isBusy || generationBlocked}
            onChange={(event) => onRevisePromptChange(event.target.value)}
          />
        </label>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={
            !revisePrompt.trim() ||
            !validationValid ||
            isBusy ||
            generationBlocked
          }
          onClick={onRevise}
        >
          <Sparkles size={14} aria-hidden />
          {busyOperation === "revise" ? "Revising…" : "Revise with AI"}
        </Button>
        {reviseFailure && (
          <p className="editor-plan-field-error" role="alert">
            {reviseFailure}
            <Button type="button" variant="ghost" size="xs" onClick={onDismissReviseFailure}>
              Dismiss
            </Button>
          </p>
        )}
      </div>

      {providerFailure && (
        <div className="editor-plan-provider-failure" role="alert">
          <p>{providerFailure.message}</p>
          {providerFailure.compositionPlanSuggestion &&
            !providerFailure.compositionPlanSuggestionUnusable && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={onApplyProviderSuggestion}
              >
                Use provider suggestion
              </Button>
            )}
          <Button type="button" variant="ghost" size="xs" onClick={onDismissProviderFailure}>
            Dismiss
          </Button>
        </div>
      )}
    </>
  );
}
