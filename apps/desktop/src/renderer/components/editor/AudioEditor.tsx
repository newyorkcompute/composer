"use client";

import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import { cn } from "@/lib/utils";
import { AudioEditorClipContent } from "./AudioEditorClipContent";
import { AudioEditorHeader } from "./AudioEditorHeader";
import { PanelResizeSeparator } from "./PanelResizeSeparator";
import { useAudioEditorSelection } from "./useAudioEditorSelection";

interface AudioEditorProps {
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  panelHeight: number;
  onPanelHeightPreview: (height: number) => void;
  onPanelHeightChange: (height: number) => void;
  panelHeightBounds: {
    min: number;
    max: number;
    default: number;
  };
}

export function AudioEditor({
  collapsed,
  onCollapsedChange,
  panelHeight,
  onPanelHeightPreview,
  onPanelHeightChange,
  panelHeightBounds,
}: AudioEditorProps) {
  const {
    project,
    selectedClipContext,
    selectedClip,
    isPreviewClip,
    isLocked,
    isDisabled,
  } = useAudioEditorSelection();

  return (
    <div
      className={cn(
        "editor-piano-roll editor-audio-editor",
        isDisabled && "is-disabled",
        collapsed && "is-collapsed",
      )}
      role="region"
      aria-label="Audio editor"
      onPointerDownCapture={() => {
        setActiveEditingSurface("arrangement");
      }}
    >
      {!collapsed && (
        <PanelResizeSeparator
          orientation="horizontal"
          value={panelHeight}
          min={panelHeightBounds.min}
          max={panelHeightBounds.max}
          defaultValue={panelHeightBounds.default}
          onChange={onPanelHeightPreview}
          onCommit={onPanelHeightChange}
          className="editor-resize-handle-piano"
          label="Resize audio editor. Drag up to expand, down to shrink. Double-click to reset."
        />
      )}

      <AudioEditorHeader
        collapsed={collapsed}
        onCollapsedChange={onCollapsedChange}
        selectedClip={selectedClip}
        trackName={selectedClipContext?.trackName}
        isPreviewClip={isPreviewClip}
        isLocked={isLocked}
      />

      <div
        className="editor-piano-roll-body editor-audio-editor-body"
        hidden={collapsed}
        inert={collapsed}
      >
        {selectedClip ? (
          <AudioEditorClipContent clip={selectedClip} tempoBpm={project.tempo} />
        ) : (
          <div className="editor-audio-editor-empty">
            Select an audio clip to inspect its waveform and envelope.
          </div>
        )}
      </div>
    </div>
  );
}
