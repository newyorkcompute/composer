"use client";

import { useEffect, useState } from "react";

import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { AudioInpaintTarget } from "@/lib/music/audio-inpaint-preview";
import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import type { ChatRequest } from "@/lib/agent/chat-request";
import type { MoveCycleWithBars } from "@/hooks/useCycleWithSong";
import { ChatPanel } from "./ChatPanel";
import { PanelResizeSeparator } from "./PanelResizeSeparator";

export interface RightRailProps {
  open: boolean;
  onClose?: () => void;
  audioTarget: AudioGenerationTarget | null;
  audioInpaintTarget?: AudioInpaintTarget | null;
  audioReferenceConditioningTarget?: AudioReferenceConditioningTarget | null;
  /** A message another panel wants sent. */
  chatRequest?: ChatRequest | null;
  onChatRequestHandled?: () => void;
  planOpenRequest?: import("@/hooks/useCompositionPlanEditorState").ExternalPlanOpenRequest | null;
  onPlanOpenRequestHandled?: () => void;
  moveCycleWithBars: MoveCycleWithBars;
  onAudioTargetClear: () => void;
  onAudioInpaintTargetClear: () => void;
  onAudioReferenceConditioningTargetClear: () => void;
  desktopWidth: number;
  onDesktopWidthPreview: (width: number) => void;
  onDesktopWidthChange: (width: number) => void;
  desktopWidthBounds: { min: number; max: number; default: number };
  mobileHeight: number;
  onMobileHeightPreview: (height: number) => void;
  onMobileHeightChange: (height: number) => void;
  mobileHeightBounds: { min: number; max: number; default: number };
  layoutBreakpoint: number;
  onOpenSettings?: () => void;
  agentAvailabilityRefreshToken?: number;
}

export function RightRail({
  open,
  onClose,
  audioTarget,
  audioInpaintTarget,
  audioReferenceConditioningTarget,
  chatRequest,
  onChatRequestHandled,
  planOpenRequest,
  onPlanOpenRequestHandled,
  moveCycleWithBars,
  onAudioTargetClear,
  onAudioInpaintTargetClear,
  onAudioReferenceConditioningTargetClear,
  desktopWidth,
  onDesktopWidthPreview,
  onDesktopWidthChange,
  desktopWidthBounds,
  mobileHeight,
  onMobileHeightPreview,
  onMobileHeightChange,
  mobileHeightBounds,
  layoutBreakpoint,
  onOpenSettings,
  agentAvailabilityRefreshToken,
}: RightRailProps) {
  const [isNarrowLayout, setIsNarrowLayout] = useState(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia(`(max-width: ${layoutBreakpoint}px)`);
    const updateLayout = () => setIsNarrowLayout(mediaQuery.matches);
    updateLayout();
    mediaQuery.addEventListener("change", updateLayout);
    return () => mediaQuery.removeEventListener("change", updateLayout);
  }, [layoutBreakpoint]);

  return (
    <aside
      className="editor-composer"
      aria-label="Side panel"
      data-state={open ? "open" : "closed"}
      aria-hidden={!open}
      inert={!open ? true : undefined}
    >
      <PanelResizeSeparator
        orientation="vertical"
        value={desktopWidth}
        min={desktopWidthBounds.min}
        max={desktopWidthBounds.max}
        defaultValue={desktopWidthBounds.default}
        onChange={onDesktopWidthPreview}
        onCommit={onDesktopWidthChange}
        className="editor-resize-handle-composer-desktop"
        label="Resize side panel. Drag left to widen, right to narrow. Double-click to reset."
        hidden={isNarrowLayout}
      />
      <PanelResizeSeparator
        orientation="horizontal"
        value={mobileHeight}
        min={mobileHeightBounds.min}
        max={mobileHeightBounds.max}
        defaultValue={mobileHeightBounds.default}
        onChange={onMobileHeightPreview}
        onCommit={onMobileHeightChange}
        className="editor-resize-handle-composer-mobile"
        label="Resize side panel. Drag up to expand, down to shrink. Double-click to reset."
        hidden={!isNarrowLayout}
      />

      <div className="flex min-h-0 flex-1 flex-col">
        <ChatPanel
          isOpen={open}
          onClose={onClose}
          audioTarget={audioTarget}
          audioInpaintTarget={audioInpaintTarget}
          audioReferenceConditioningTarget={audioReferenceConditioningTarget}
          chatRequest={chatRequest}
          onChatRequestHandled={onChatRequestHandled}
          planOpenRequest={planOpenRequest}
          onPlanOpenRequestHandled={onPlanOpenRequestHandled}
          moveCycleWithBars={moveCycleWithBars}
          onAudioTargetClear={onAudioTargetClear}
          onAudioInpaintTargetClear={onAudioInpaintTargetClear}
          onAudioReferenceConditioningTargetClear={
            onAudioReferenceConditioningTargetClear
          }
          onOpenSettings={onOpenSettings}
          agentAvailabilityRefreshToken={agentAvailabilityRefreshToken}
        />
      </div>
    </aside>
  );
}
