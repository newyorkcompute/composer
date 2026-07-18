"use client";

import { useMemo } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useProjectStore } from "@/hooks/useProjectStore";
import {
  DEFAULT_AUDIO_GAIN,
  gainToDb,
} from "@/lib/editor/audio-clip-edit";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import { isPreviewOnlyClip } from "@/lib/project";
import type { AudioClip, TrackId } from "@/lib/project";
import { cn } from "@/lib/utils";
import { waveformCache } from "@/lib/audio/waveform-cache";
import { AudioClipWaveform } from "./AudioClipWaveform";
import { PanelResizeSeparator } from "./PanelResizeSeparator";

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

function formatBeats(beats: number): string {
  return beats.toFixed(beats % 1 === 0 ? 0 : 2);
}

function formatGainDb(gain: number): string {
  if (gain <= 0) return "-∞ dB";
  const db = gainToDb(gain);
  const rounded = Math.round(db * 10) / 10;
  return `${rounded > 0 ? "+" : ""}${rounded.toFixed(1)} dB`;
}

export function AudioEditor({
  collapsed,
  onCollapsedChange,
  panelHeight,
  onPanelHeightPreview,
  onPanelHeightChange,
  panelHeightBounds,
}: AudioEditorProps) {
  const { project, store } = useProjectStore();

  const selectedClipContext = useMemo(() => {
    if (project.selection.clipIds.length !== 1) return null;
    const clipId = project.selection.clipIds[0];
    for (const track of project.tracks) {
      if (track.kind !== "audio") continue;
      const clip = track.clips.find((candidate) => candidate.id === clipId);
      if (clip) {
        return { clip, trackId: track.id as TrackId, trackName: track.name };
      }
    }
    return null;
  }, [project]);

  const selectedClip: AudioClip | null = selectedClipContext?.clip ?? null;
  const trackId = selectedClipContext?.trackId ?? null;
  const isPreviewClip =
    selectedClip && trackId
      ? isPreviewOnlyClip(store, trackId, selectedClip.id)
      : false;
  const isLocked = selectedClip?.locked ?? false;
  const isDisabled = !selectedClip;

  const gain = selectedClip?.gain ?? DEFAULT_AUDIO_GAIN;
  const fadeIn = selectedClip?.fadeInBeats ?? 0;
  const fadeOut = selectedClip?.fadeOutBeats ?? 0;
  const sourceOffset = selectedClip?.sourceOffsetBeats ?? 0;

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

      <div className="editor-piano-roll-header">
        <div className="flex min-w-0 items-center gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="h-6 w-6 shrink-0"
                onClick={() => onCollapsedChange(!collapsed)}
                aria-label={collapsed ? "Expand audio editor" : "Collapse audio editor"}
                aria-expanded={!collapsed}
                aria-pressed={!collapsed}
              >
                {collapsed ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {collapsed ? "Expand audio editor" : "Collapse audio editor"}
            </TooltipContent>
          </Tooltip>
          <span className="editor-detail-mode">
            <span>Detail</span>
            <strong>Audio Inspector</strong>
          </span>
          <span className="truncate text-xs font-medium">
            {selectedClip ? selectedClip.name : "No audio clip selected"}
          </span>
          {selectedClip && (
            <span className="editor-detail-meta">
              {formatBeats(selectedClip.durationBeats)} beats
              {!collapsed && isPreviewClip ? " · preview (read-only)" : ""}
              {!collapsed && !isPreviewClip && isLocked ? " · locked (read-only)" : ""}
            </span>
          )}
        </div>
        {selectedClipContext && (
          <span className="editor-detail-meta">
            {selectedClipContext.trackName}
          </span>
        )}
      </div>

      <div
        className="editor-piano-roll-body editor-audio-editor-body"
        hidden={collapsed}
        inert={collapsed}
      >
        {selectedClip ? (
          <>
            <div className="editor-audio-editor-waveform">
              <AudioClipWaveform
                assetPath={selectedClip.assetPath}
                cacheNamespace={waveformCache.getNamespace()}
                sourceOffsetBeats={sourceOffset}
                durationBeats={selectedClip.durationBeats}
                tempoBpm={project.tempo}
                fadeInBeats={fadeIn}
                fadeOutBeats={fadeOut}
                fit="stretch"
                className="editor-audio-editor-waveform-canvas"
              />
            </div>
            <aside className="editor-audio-editor-meta" aria-label="Clip properties">
              <dl className="editor-audio-editor-meta-list">
                <div>
                  <dt>Gain</dt>
                  <dd>{formatGainDb(gain)}</dd>
                </div>
                <div>
                  <dt>Fade in</dt>
                  <dd>{formatBeats(fadeIn)} beats</dd>
                </div>
                <div>
                  <dt>Fade out</dt>
                  <dd>{formatBeats(fadeOut)} beats</dd>
                </div>
                <div>
                  <dt>Source offset</dt>
                  <dd>{formatBeats(sourceOffset)} beats</dd>
                </div>
                <div>
                  <dt>Duration</dt>
                  <dd>{formatBeats(selectedClip.durationBeats)} beats</dd>
                </div>
              </dl>
              <p className="editor-audio-editor-hint">
                Trim and fades can be edited on the clip in the arrangement.
              </p>
            </aside>
          </>
        ) : (
          <div className="editor-audio-editor-empty">
            Select an audio clip to inspect its waveform and envelope.
          </div>
        )}
      </div>
    </div>
  );
}
