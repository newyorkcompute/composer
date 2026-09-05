"use client";

import { Button } from "@/components/ui/button";

interface AudioEditorClipActionsProps {
  canRegenerateSelection: boolean;
  onRegenerateSelection?: () => void;
  canUseAsReference: boolean;
  onUseAsReference?: () => void;
  canSeparateStems: boolean;
  onSeparateStems?: () => void;
}

export function AudioEditorClipActions({
  canRegenerateSelection,
  onRegenerateSelection,
  canUseAsReference,
  onUseAsReference,
  canSeparateStems,
  onSeparateStems,
}: AudioEditorClipActionsProps) {
  const showActions =
    (canRegenerateSelection && onRegenerateSelection) ||
    (canUseAsReference && onUseAsReference) ||
    (canSeparateStems && onSeparateStems);

  if (!showActions) {
    return null;
  }

  return (
    <div className="editor-audio-editor-actions">
      {canRegenerateSelection && onRegenerateSelection && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-label="Regenerate selection in Composer"
          onClick={onRegenerateSelection}
        >
          Regenerate selection
        </Button>
      )}
      {canUseAsReference && onUseAsReference && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-label="Use as reference in Composer"
          onClick={onUseAsReference}
        >
          Use as reference
        </Button>
      )}
      {canSeparateStems && onSeparateStems && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-label="Separate stems in Composer"
          onClick={onSeparateStems}
        >
          Separate stems
        </Button>
      )}
    </div>
  );
}
