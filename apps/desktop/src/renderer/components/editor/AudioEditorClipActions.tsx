"use client";

import { Button } from "@/components/ui/button";
import { cancelTrackedMusicRequest } from "@/lib/music/music-request-tracker";
import { useStemProgress } from "@/lib/stems/stem-progress";

interface AudioEditorClipActionsProps {
  tempoToggle: "original" | "match" | null;
  onToggleTempoMatch: () => void;
  canRegenerateSelection: boolean;
  onRegenerateSelection?: () => void;
  canUseAsReference: boolean;
  onUseAsReference?: () => void;
  onSeparateStems?: () => void;
  canEditPlan: boolean;
  onEditPlan?: () => void;
}

type ClipAction = {
  enabled: boolean;
  onClick?: () => void;
  label: string;
  ariaLabel: string;
};

export function AudioEditorClipActions(props: AudioEditorClipActionsProps) {
  const tempoLabel =
    props.tempoToggle === "match" ? "Match project tempo" : "Original speed";
  const stemProgress = useStemProgress();
  const stemLabel = stemProgress ? "Stop splitting" : "Separate stems";
  const actions: ClipAction[] = [
    {
      enabled: props.tempoToggle !== null,
      onClick: props.onToggleTempoMatch,
      label: tempoLabel,
      ariaLabel: tempoLabel,
    },
    {
      enabled: props.canRegenerateSelection,
      onClick: props.onRegenerateSelection,
      label: "Regenerate selection",
      ariaLabel: "Regenerate selection in Composer",
    },
    {
      enabled: props.canUseAsReference,
      onClick: props.onUseAsReference,
      label: "Use as reference",
      ariaLabel: "Use as reference in Composer",
    },
    {
      enabled: props.canEditPlan,
      onClick: props.onEditPlan,
      label: "Edit plan",
      ariaLabel: "Edit composition plan in Composer",
    },
    {
      enabled: props.onSeparateStems !== undefined,
      onClick: stemProgress
        ? () => cancelTrackedMusicRequest(stemProgress.requestId)
        : props.onSeparateStems,
      label: stemLabel,
      ariaLabel: stemLabel,
    },
  ];

  const visibleActions = actions.filter((action) => action.enabled && action.onClick);
  if (visibleActions.length === 0) {
    return null;
  }

  return (
    <div className="editor-audio-editor-actions">
      {visibleActions.map((action) => (
        <Button
          key={action.label}
          type="button"
          variant="secondary"
          size="sm"
          aria-label={action.ariaLabel}
          onClick={action.onClick}
        >
          {action.label}
        </Button>
      ))}
    </div>
  );
}
