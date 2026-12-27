"use client";

import { Plus, X } from "lucide-react";

import { Button } from "@composer/ui/components/button";
import type { CompositionPlanEditorSession } from "@composer/desktop/shared/composition-plan-editor-model";

export interface CompositionPlanEditorHeaderProps {
  session: CompositionPlanEditorSession;
  summary: string;
  canUseLatestChatDraft?: boolean;
  onUseLatestChatDraft?: () => void;
  onClose?: () => void;
  onAddChunk: () => void;
}

export function CompositionPlanEditorHeader({
  session,
  summary,
  canUseLatestChatDraft,
  onUseLatestChatDraft,
  onClose,
  onAddChunk,
}: CompositionPlanEditorHeaderProps) {
  return (
    <header className="editor-plan-editor-header">
      <div>
        <h3 className="editor-plan-editor-title">Composition plan</h3>
        <p className="editor-plan-editor-summary">{summary}</p>
      </div>
      <div className="editor-plan-editor-header-actions">
        {canUseLatestChatDraft && onUseLatestChatDraft && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onUseLatestChatDraft}
          >
            Use latest chat draft
          </Button>
        )}
        {onClose && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Close composition plan editor"
            onClick={onClose}
          >
            <X size={14} />
          </Button>
        )}
        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-label="Add section"
          disabled={session.chunks.length >= 30}
          onClick={onAddChunk}
        >
          <Plus size={14} aria-hidden />
          Add section
        </Button>
      </div>
    </header>
  );
}
