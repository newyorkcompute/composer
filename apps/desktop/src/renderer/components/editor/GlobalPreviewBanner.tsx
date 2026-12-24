"use client";

import { Check, PanelRightOpen, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  formatPreviewAlignmentTimingLine,
  summarizePreview,
} from "@composer/song/preview-summary";
import type { PreviewTransaction, Project } from "@composer/song";
import type { PreviewActionError } from "@/lib/preview/preview-actions";

interface GlobalPreviewBannerProps {
  project: Project;
  preview: PreviewTransaction;
  isBusy: boolean;
  isRejecting: boolean;
  applyError: PreviewActionError | null;
  rejectError: PreviewActionError | null;
  onSelectTake: (takeId: string) => void;
  onApply: () => void;
  onReject: () => void | Promise<void>;
  onRevealComposer: () => void;
}

function formatSummaryLine(summary: ReturnType<typeof summarizePreview>): string {
  const parts: string[] = [];
  if (summary.trackNames.length > 0) {
    parts.push(summary.trackNames.join(", "));
  }
  if (summary.clipCount > 0) {
    parts.push(
      summary.clipCount === 1 ? "1 clip" : `${summary.clipCount} clips`,
    );
  }
  if (summary.barRangeLabel) {
    parts.push(summary.barRangeLabel);
  }
  if (summary.takeCount > 1) {
    parts.push(`${summary.takeCount} takes`);
  }
  if (summary.willCommitSections) {
    parts.push("sections commit on Apply");
  }
  return parts.length > 0 ? parts.join(" · ") : "Pending AI changes";
}

export function GlobalPreviewBanner({
  project,
  preview,
  isBusy,
  isRejecting,
  applyError,
  rejectError,
  onSelectTake,
  onApply,
  onReject,
  onRevealComposer,
}: GlobalPreviewBannerProps) {
  const summary = summarizePreview(project, preview);
  const actionError = applyError ?? rejectError;
  const controlsDisabled = isBusy || isRejecting;
  const showTakeSwitcher = preview.takes.length > 1;

  return (
    <section
      className="editor-global-preview-banner"
      aria-label="Active AI preview"
    >
      <div className="editor-global-preview-banner-copy">
        <p className="editor-global-preview-banner-title">
          <span className="editor-global-preview-banner-label">Unapplied preview</span>
          <strong>{summary.takeName}</strong>
        </p>
        {summary.alignmentTiming ? (
          <p
            className="editor-global-preview-banner-timing"
            aria-label="Alignment timing"
          >
            {formatPreviewAlignmentTimingLine(summary.alignmentTiming)}
          </p>
        ) : null}
        {summary.description ? (
          <p className="editor-global-preview-banner-description">
            {summary.description}
          </p>
        ) : null}
        <p className="editor-global-preview-banner-meta">
          {formatSummaryLine(summary)}. Apply commits one undoable change and keeps
          generated audio. Reject deletes staged preview files. Unfinished staged
          previews are discarded on the next launch if Composer closes unexpectedly.
        </p>
        {actionError ? (
          <p
            className="editor-global-preview-banner-error"
            role="alert"
            aria-live="assertive"
          >
            {actionError.message}
          </p>
        ) : null}
      </div>
      <div className="editor-global-preview-banner-actions">
        {showTakeSwitcher ? (
          <div
            className="editor-global-preview-banner-takes"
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
                disabled={controlsDisabled}
              >
                {take.name}
              </Button>
            ))}
          </div>
        ) : null}
        <Button
          type="button"
          size="sm"
          onClick={onApply}
          disabled={controlsDisabled}
        >
          <Check size={14} />
          Apply
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void onReject()}
          disabled={controlsDisabled}
        >
          <X size={14} />
          Reject
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onRevealComposer}
          aria-label="Open Composer panel"
        >
          <PanelRightOpen size={14} />
          Composer
        </Button>
      </div>
    </section>
  );
}
