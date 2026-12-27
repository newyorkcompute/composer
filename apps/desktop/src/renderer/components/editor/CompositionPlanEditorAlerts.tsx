"use client";

import { Button } from "@composer/ui/components/button";

export interface CompositionPlanEditorAlertsProps {
  exceedsPlacement: boolean;
  placementEndBar?: number;
  startBar: number;
  generationBlockedReason: string | null;
  blockedMessage: string | null;
  statusMessage: string | null;
  planErrors: string[];
  onDismissBlockedMessage: () => void;
  onDismissStatusMessage: () => void;
}

export function CompositionPlanEditorAlerts({
  exceedsPlacement,
  placementEndBar,
  startBar,
  generationBlockedReason,
  blockedMessage,
  statusMessage,
  planErrors,
  onDismissBlockedMessage,
  onDismissStatusMessage,
}: CompositionPlanEditorAlertsProps) {
  return (
    <>
      {exceedsPlacement && (
        <p className="editor-plan-warning" role="status">
          {placementEndBar != null
            ? `Estimated length exceeds the selected placement (bars ${startBar + 1}–${placementEndBar}).`
            : "Estimated length exceeds the longest a project can be."}
        </p>
      )}

      {generationBlockedReason && (
        <p className="editor-plan-warning" role="status">
          {generationBlockedReason}
        </p>
      )}

      {blockedMessage && (
        <p className="editor-plan-field-error" role="alert">
          {blockedMessage}
          <Button type="button" variant="ghost" size="xs" onClick={onDismissBlockedMessage}>
            Dismiss
          </Button>
        </p>
      )}

      {statusMessage && (
        <p className="editor-plan-warning" role="status">
          {statusMessage}
          <Button type="button" variant="ghost" size="xs" onClick={onDismissStatusMessage}>
            Dismiss
          </Button>
        </p>
      )}

      {planErrors.map((error) => (
        <p key={error} className="editor-plan-field-error" role="alert">
          {error}
        </p>
      ))}
    </>
  );
}
