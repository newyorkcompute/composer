"use client";

import { useEffect, useState } from "react";
import { AudioLines, Sparkles, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import { ChatPanel } from "./ChatPanel";
import { LoopBrowserPanel } from "./LoopBrowserPanel";
import { PanelResizeSeparator } from "./PanelResizeSeparator";

export type RightRailTab = "composer" | "loops";

export interface RightRailProps {
  open: boolean;
  onClose?: () => void;
  audioTarget: AudioGenerationTarget | null;
  onAudioTargetClear: () => void;
  desktopWidth: number;
  onDesktopWidthPreview: (width: number) => void;
  onDesktopWidthChange: (width: number) => void;
  desktopWidthBounds: { min: number; max: number; default: number };
  mobileHeight: number;
  onMobileHeightPreview: (height: number) => void;
  onMobileHeightChange: (height: number) => void;
  mobileHeightBounds: { min: number; max: number; default: number };
  layoutBreakpoint: number;
}

export function RightRail({
  open,
  onClose,
  audioTarget,
  onAudioTargetClear,
  desktopWidth,
  onDesktopWidthPreview,
  onDesktopWidthChange,
  desktopWidthBounds,
  mobileHeight,
  onMobileHeightPreview,
  onMobileHeightChange,
  mobileHeightBounds,
  layoutBreakpoint,
}: RightRailProps) {
  const [tab, setTab] = useState<RightRailTab>("composer");
  const [isNarrowLayout, setIsNarrowLayout] = useState(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia(`(max-width: ${layoutBreakpoint}px)`);
    const updateLayout = () => setIsNarrowLayout(mediaQuery.matches);
    updateLayout();
    mediaQuery.addEventListener("change", updateLayout);
    return () => mediaQuery.removeEventListener("change", updateLayout);
  }, [layoutBreakpoint]);

  // Jump to Composer when the user starts an audio-generation target.
  useEffect(() => {
    if (audioTarget) setTab("composer");
  }, [audioTarget]);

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
            type="button"
            role="tab"
            id="right-rail-tab-composer"
            aria-controls="right-rail-panel-composer"
            aria-selected={tab === "composer"}
            className={cn(
              "editor-rail-tab",
              tab === "composer" && "is-selected",
            )}
            onClick={() => setTab("composer")}
          >
            <Sparkles size={14} aria-hidden />
            Composer
          </button>
          <button
            type="button"
            role="tab"
            id="right-rail-tab-loops"
            aria-controls="right-rail-panel-loops"
            aria-selected={tab === "loops"}
            className={cn("editor-rail-tab", tab === "loops" && "is-selected")}
            onClick={() => setTab("loops")}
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
          onAudioTargetClear={onAudioTargetClear}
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
