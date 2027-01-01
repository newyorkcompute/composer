import { Button } from "@composer/ui/components/button";

/** Says why the steps can't be changed. */
export function StepsNotice({ isPreview, isLocked }: { isPreview: boolean; isLocked: boolean }) {
  if (isPreview) {
    return (
      <p className="editor-detail-notice is-warning">
        Apply or reject the preview to edit the steps in this clip.
      </p>
    );
  }
  if (!isLocked) return null;
  return (
    <p className="editor-detail-notice">This clip is locked, so its steps can’t be changed.</p>
  );
}

export function NoDrumClip({ onNewBeat }: { onNewBeat: () => void }) {
  return (
    <div className="editor-steps-empty">
      <p className="text-xs text-muted-foreground">Select a drum clip, or start a new one</p>
      <Button type="button" size="sm" variant="secondary" onClick={onNewBeat}>
        New beat
      </Button>
    </div>
  );
}

/** Shows or hides the sounds that few beats use. */
export function MoreSoundsButton({
  hiddenCount,
  isExpanded,
  onToggle,
}: {
  hiddenCount: number;
  isExpanded: boolean;
  onToggle: () => void;
}) {
  if (hiddenCount === 0 && !isExpanded) return null;
  const hiddenSounds = `${hiddenCount} more ${hiddenCount === 1 ? "sound" : "sounds"}`;
  return (
    <div className="editor-steps-more">
      <Button
        type="button"
        variant="quiet"
        size="caption"
        aria-expanded={isExpanded}
        onClick={onToggle}
      >
        {isExpanded ? "Show fewer sounds" : hiddenSounds}
      </Button>
    </div>
  );
}
