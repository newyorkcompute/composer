"use client";

import { useEffect, useRef, useState } from "react";
import { AudioLines, Sparkles, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { AudioInpaintTarget } from "@/lib/music/audio-inpaint-preview";
import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import type { AudioStemSeparationTarget } from "@/lib/music/audio-stem-separation-preview";
import { ChatPanel } from "./ChatPanel";
import { LoopBrowserPanel } from "./LoopBrowserPanel";
import { PanelResizeSeparator } from "./PanelResizeSeparator";

export type RightRailTab = "composer" | "loops";

export interface RightRailProps {
  open: boolean;
  onClose?: () => void;
  tab: RightRailTab;
  onTabChange: (tab: RightRailTab) => void;
  audioTarget: AudioGenerationTarget | null;
  audioInpaintTarget?: AudioInpaintTarget | null;
  audioReferenceConditioningTarget?: AudioReferenceConditioningTarget | null;
  audioStemSeparationTarget?: AudioStemSeparationTarget | null;
  planOpenRequest?: import("@/hooks/useCompositionPlanEditorState").ExternalPlanOpenRequest | null;
  onPlanOpenRequestHandled?: () => void;
  onAudioTargetClear: () => void;
  onAudioInpaintTargetClear: () => void;
  onAudioReferenceConditioningTargetClear: () => void;
  onAudioStemSeparationTargetClear: () => void;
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
  tab,
  onTabChange,
  audioTarget,
  audioInpaintTarget,
  audioReferenceConditioningTarget,
  audioStemSeparationTarget,
  planOpenRequest,
  onPlanOpenRequestHandled,
  onAudioTargetClear,
  onAudioInpaintTargetClear,
  onAudioReferenceConditioningTargetClear,
  onAudioStemSeparationTargetClear,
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
  const composerTabRef = useRef<HTMLButtonElement>(null);
  const loopsTabRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const mediaQuery = window.matchMedia(`(max-width: ${layoutBreakpoint}px)`);
    const updateLayout = () => setIsNarrowLayout(mediaQuery.matches);
    updateLayout();
    mediaQuery.addEventListener("change", updateLayout);
    return () => mediaQuery.removeEventListener("change", updateLayout);
  }, [layoutBreakpoint]);

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    let nextTab: RightRailTab | null = null;
    if (event.key === "ArrowLeft" || event.key === "Home") {
      nextTab = "composer";
    } else if (event.key === "ArrowRight" || event.key === "End") {
      nextTab = "loops";
    }
    if (!nextTab) return;

    event.preventDefault();
    onTabChange(nextTab);
    const nextRef = nextTab === "composer" ? composerTabRef : loopsTabRef;
    requestAnimationFrame(() => nextRef.current?.focus());
  };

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

      <header className="editor-composer-header">
        <div
          className="editor-rail-tabs"
          role="tablist"
          aria-label="Side panel"
        >
          <button
            ref={composerTabRef}
            type="button"
            role="tab"
            id="right-rail-tab-composer"
            aria-controls="right-rail-panel-composer"
            aria-selected={tab === "composer"}
            tabIndex={tab === "composer" ? 0 : -1}
            className={cn(
              "editor-rail-tab",
              tab === "composer" && "is-selected",
            )}
            onClick={() => onTabChange("composer")}
            onKeyDown={handleTabKeyDown}
          >
            <Sparkles size={14} aria-hidden />
            Composer
          </button>
          <button
            ref={loopsTabRef}
            type="button"
            role="tab"
            id="right-rail-tab-loops"
            aria-controls="right-rail-panel-loops"
            aria-selected={tab === "loops"}
            tabIndex={tab === "loops" ? 0 : -1}
            className={cn("editor-rail-tab", tab === "loops" && "is-selected")}
            onClick={() => onTabChange("loops")}
            onKeyDown={handleTabKeyDown}
          >
            <AudioLines size={14} aria-hidden />
            Loops
          </button>
        </div>
        {onClose && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="ml-auto shrink-0"
            onClick={onClose}
            aria-label="Hide side panel"
          >
            <X size={14} />
          </Button>
        )}
      </header>

      <div
        id="right-rail-panel-composer"
        role="tabpanel"
        aria-labelledby="right-rail-tab-composer"
        hidden={tab !== "composer"}
        className="editor-rail-panel"
      >
        <ChatPanel
          embedded
          audioTarget={audioTarget}
          audioInpaintTarget={audioInpaintTarget}
          audioReferenceConditioningTarget={audioReferenceConditioningTarget}
          audioStemSeparationTarget={audioStemSeparationTarget}
          planOpenRequest={planOpenRequest}
          onPlanOpenRequestHandled={onPlanOpenRequestHandled}
          onAudioTargetClear={onAudioTargetClear}
          onAudioInpaintTargetClear={onAudioInpaintTargetClear}
          onAudioReferenceConditioningTargetClear={onAudioReferenceConditioningTargetClear}
          onAudioStemSeparationTargetClear={onAudioStemSeparationTargetClear}
          onOpenSettings={onOpenSettings}
          agentAvailabilityRefreshToken={agentAvailabilityRefreshToken}
        />
      </div>

      <div
        id="right-rail-panel-loops"
        role="tabpanel"
        aria-labelledby="right-rail-tab-loops"
        hidden={tab !== "loops"}
        className="editor-rail-panel"
      >
        <LoopBrowserPanel active={open && tab === "loops"} />
      </div>
    </aside>
  );
}
