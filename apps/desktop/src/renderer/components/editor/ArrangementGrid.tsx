"use client";

import type { ReactNode, RefObject } from "react";
import { SectionAddButton, SectionLane } from "./SectionLane";
import { TimelineRuler } from "./TimelineRuler";
import { TrackList } from "./TrackList";
import { ArrangementEmptyState } from "./ArrangementEmptyState";
import { ClipLane } from "./ClipLane";
import { PanelResizeSeparator } from "./PanelResizeSeparator";
import type { AudioClipEdits } from "@/hooks/useAudioClipEdits";
import type { ArrangementClipCommands } from "@/hooks/useArrangementClipCommands";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { ArrangementDropGuide } from "@/lib/editor/drop-import-options";
import type { BarRange } from "@composer/song";
import type { ChatRequest } from "@/lib/agent/chat-request";

export function ArrangementGrid({
  toolbar,
  footer,
  timelineScrollRef,
  clipScrollRef,
  trackScrollRef,
  onTimelineScroll,
  onClipScroll,
  clipCommands,
  audioClipEdits,
  audioGenerationDraft,
  onAudioGenerationDraftRangeChange,
  onGenerateAudioHere,
  onClipOpen,
  onChatRequest,
  onOpenTrack,
  onOpenDevices,
  onOpenChannel,
  onBounceTrack,
  trackHeaderWidth,
  trackHeaderSizeBounds,
  onTrackHeaderWidthPreview,
  onTrackHeaderWidthChange,
  dropGuide,
  isEmpty,
  onImportAudio,
}: {
  /** Sits over the track headers, beside the ruler. */
  toolbar: ReactNode;
  /** Sits under the tracks. */
  footer: ReactNode;
  timelineScrollRef: RefObject<HTMLDivElement | null>;
  clipScrollRef: RefObject<HTMLDivElement | null>;
  trackScrollRef: RefObject<HTMLDivElement | null>;
  onTimelineScroll: (e: React.UIEvent<HTMLDivElement>) => void;
  onClipScroll: (e: React.UIEvent<HTMLDivElement>) => void;
  clipCommands: ArrangementClipCommands;
  audioClipEdits: AudioClipEdits;
  audioGenerationDraft: AudioGenerationTarget | null;
  onAudioGenerationDraftRangeChange: (barRange: BarRange) => void;
  onGenerateAudioHere: (target: AudioGenerationTarget) => void;
  onClipOpen: () => void;
  onChatRequest: (request: ChatRequest) => void;
  onOpenTrack: () => void;
  onOpenDevices: () => void;
  /** For a group or a shared effect. */
  onOpenChannel: (channelId: string) => void;
  onBounceTrack: (trackId: string) => void | Promise<void>;
  trackHeaderWidth: number;
  trackHeaderSizeBounds: { min: number; max: number; default: number };
  onTrackHeaderWidthPreview: (width: number) => void;
  onTrackHeaderWidthChange: (width: number) => void;
  dropGuide: ArrangementDropGuide | null;
  /** Without tracks, a first step covers the grid. */
  isEmpty: boolean;
  onImportAudio: () => void | Promise<void>;
}) {
  return (
    <div className="editor-arrangement-content">
      <div className="editor-timeline-header">
        <div className="editor-timeline-gutter">
          <div className="editor-section-gutter">
            <SectionAddButton />
          </div>
          <div className="editor-ruler-gutter">{toolbar}</div>
        </div>
        <div
          className="editor-timeline-scroll"
          ref={timelineScrollRef}
          onScroll={onTimelineScroll}
          title="Scroll horizontally · Shift+wheel: horizontal · Cmd/Ctrl+wheel: time zoom"
        >
          <SectionLane />
          <TimelineRuler />
        </div>
      </div>

      <div className="editor-arrangement">
        <div className="editor-track-gutter">
          <div ref={trackScrollRef} className="editor-track-scroll">
            <TrackList
              onOpenTrack={onOpenTrack}
              onOpenDevices={onOpenDevices}
              onOpenChannel={onOpenChannel}
              onBounceTrack={onBounceTrack}
            />
          </div>
        </div>
        <div
          ref={clipScrollRef}
          className="editor-clip-scroll-wrap editor-scrollbar"
          role="region"
          aria-label="Arrangement"
          tabIndex={0}
          onScroll={onClipScroll}
          // Would cover the words of the first step.
          title={
            isEmpty
              ? undefined
              : "Scroll: trackpad or wheel · Shift+wheel: horizontal · Cmd/Ctrl+wheel: time zoom · Option/Alt+wheel: track height"
          }
        >
          <ClipLane
            commands={clipCommands}
            audioClipEdits={audioClipEdits}
            audioGenerationDraft={audioGenerationDraft}
            onAudioGenerationDraftRangeChange={onAudioGenerationDraftRangeChange}
            onGenerateAudioHere={onGenerateAudioHere}
            onClipOpen={onClipOpen}
            onChatRequest={onChatRequest}
            dropGuide={dropGuide}
          />
        </div>
        <ArrangementEmptyState onImportAudio={onImportAudio} />
      </div>

      <div className="editor-arrangement-footer">{footer}</div>

      <PanelResizeSeparator
        orientation="vertical"
        edge="end"
        value={trackHeaderWidth}
        min={trackHeaderSizeBounds.min}
        max={trackHeaderSizeBounds.max}
        defaultValue={trackHeaderSizeBounds.default}
        onChange={onTrackHeaderWidthPreview}
        onCommit={onTrackHeaderWidthChange}
        className="editor-resize-handle-track-header"
        label="Resize track controls. Drag right to widen, left to narrow. Double-click to reset."
      />
    </div>
  );
}
