"use client";

import { useEffect, useRef, useState } from "react";
import {
  Clock3,
  Loader2,
  Music2,
  Sparkles,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { BarRange } from "@/lib/project";
import { MAX_USER_MUSIC_PROMPT_LENGTH } from "@/lib/music/elevenlabs-generation";
import {
  AUDIO_GENERATION_BAR_PRESETS,
  applyAudioGenerationBarCount,
} from "@/lib/music/audio-generation-range";
import { PanelResizeSeparator } from "./PanelResizeSeparator";

export type AudioGenerationPhase = "ready" | "generating";

interface AudioGenerationPanelProps {
  hidden?: boolean;
  trackName: string;
  barRange: BarRange;
  musicLengthMs: number;
  wasClamped: boolean;
  phase: AudioGenerationPhase;
  error: string | null;
  projectLengthBars: number;
  onClose: () => void;
  onBarRangeChange: (barRange: BarRange) => void;
  onGenerate: (prompt: string) => void;
  desktopWidth: number;
  onDesktopWidthPreview: (width: number) => void;
  onDesktopWidthChange: (width: number) => void;
  desktopWidthBounds: {
    min: number;
    max: number;
    default: number;
  };
  mobileHeight: number;
  onMobileHeightPreview: (height: number) => void;
  onMobileHeightChange: (height: number) => void;
  mobileHeightBounds: {
    min: number;
    max: number;
    default: number;
  };
  layoutBreakpoint: number;
}

const PROMPT_SUGGESTIONS = [
  "Warm atmospheric pad with subtle movement",
  "Percussive electronic texture with a clean ending",
  "Cinematic riser that builds tension",
] as const;

export function AudioGenerationPanel({
  hidden,
  trackName,
  barRange,
  musicLengthMs,
  wasClamped,
  phase,
  error,
  projectLengthBars,
  onClose,
  onBarRangeChange,
  onGenerate,
  desktopWidth,
  onDesktopWidthPreview,
  onDesktopWidthChange,
  desktopWidthBounds,
  mobileHeight,
  onMobileHeightPreview,
  onMobileHeightChange,
  mobileHeightBounds,
  layoutBreakpoint,
}: AudioGenerationPanelProps) {
  const [prompt, setPrompt] = useState("");
  const [isNarrowLayout, setIsNarrowLayout] = useState(false);
  const promptRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const mediaQuery = window.matchMedia(`(max-width: ${layoutBreakpoint}px)`);
    const updateLayout = () => setIsNarrowLayout(mediaQuery.matches);
    updateLayout();
    mediaQuery.addEventListener("change", updateLayout);
    return () => mediaQuery.removeEventListener("change", updateLayout);
  }, [layoutBreakpoint]);

  useEffect(() => {
    if (!hidden) promptRef.current?.focus();
  }, [hidden]);

  const submit = () => {
    const trimmed = prompt.trim();
    if (!trimmed || phase === "generating") return;
    onGenerate(trimmed);
  };

  const seconds = Math.round(musicLengthMs / 1_000);
  const barCount = barRange.endBar - barRange.startBar;
  const rangeLabel = `Bars ${barRange.startBar + 1}–${barRange.endBar}`;

  return (
    <aside
      className="editor-composer editor-audio-generation-panel"
      aria-label="Generate audio"
      hidden={hidden}
      inert={hidden ? true : undefined}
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
        label="Resize Generate Audio panel. Drag left to widen, right to narrow. Double-click to reset."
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
        label="Resize Generate Audio panel. Drag up to expand, down to shrink. Double-click to reset."
        hidden={!isNarrowLayout}
      />

      <header className="editor-composer-header editor-audio-generation-panel-header">
        <div className="rounded-md border border-border bg-(--surface-control) p-1.5 text-(--pink)">
          <Sparkles size={15} aria-hidden />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">Generate audio</h2>
          <p className="mt-0.5 text-[0.6875rem] leading-snug text-muted-foreground">
            Create a layer for the highlighted timeline range.
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="ml-auto"
          onClick={onClose}
          aria-label="Close audio generation"
        >
          <X size={14} />
        </Button>
      </header>

      <div className="editor-audio-generation-panel-body p-4">
            <div className="flex flex-wrap gap-2" aria-label="Generation scope">
              <Badge variant="secondary">
                <Music2 size={12} aria-hidden />
                {trackName}
              </Badge>
              <Badge variant="outline">{rangeLabel}</Badge>
              <Badge variant="outline">
                <Clock3 size={12} aria-hidden />
                {seconds}s
              </Badge>
              <Badge variant="outline">{barCount} bars</Badge>
              <Badge variant="outline">ElevenLabs · Music v2</Badge>
            </div>

            {wasClamped && (
              <p className="mt-3 text-xs text-(--yellow)">
                This generation is capped at 30 seconds for the initial integration.
              </p>
            )}

            <div className="mt-5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-medium">Length</span>
                <span className="text-[0.6875rem] text-muted-foreground">
                  Drag either edge of the highlighted range
                </span>
              </div>
              <div
                className="mt-2 flex flex-wrap gap-2"
                role="group"
                aria-label="Audio generation length"
              >
                {AUDIO_GENERATION_BAR_PRESETS.map((preset) => (
                  <Button
                    key={preset}
                    type="button"
                    variant={barCount === preset ? "default" : "outline"}
                    size="xs"
                    disabled={phase === "generating"}
                    aria-pressed={barCount === preset}
                    onClick={() =>
                      onBarRangeChange(
                        applyAudioGenerationBarCount(
                          barRange,
                          preset,
                          projectLengthBars,
                        ),
                      )
                    }
                  >
                    {preset} bars
                  </Button>
                ))}
              </div>
            </div>

            <label
              htmlFor="audio-generation-prompt"
              className="mt-5 block text-xs font-medium"
            >
              Describe the layer
            </label>
            <Textarea
              ref={promptRef}
              id="audio-generation-prompt"
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              placeholder="A spacious analog pad with slow filter movement, no drums…"
              rows={4}
              maxLength={MAX_USER_MUSIC_PROMPT_LENGTH}
              disabled={phase === "generating"}
              className="mt-2 min-h-24 resize-none text-sm"
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  (event.metaKey || event.ctrlKey)
                ) {
                  event.preventDefault();
                  submit();
                }
              }}
            />
            <div className="mt-2 flex items-center justify-between gap-3 text-[0.6875rem] text-muted-foreground">
              <span>⌘↵ to generate</span>
              <span>
                {prompt.length}/{MAX_USER_MUSIC_PROMPT_LENGTH}
              </span>
            </div>

            {phase === "ready" && (
              <div className="mt-4 flex flex-wrap gap-2">
                {PROMPT_SUGGESTIONS.map((suggestion) => (
                  <Button
                    key={suggestion}
                    type="button"
                    variant="outline"
                    size="xs"
                    className="h-auto whitespace-normal px-2 py-1 text-left text-[0.6875rem] font-normal text-muted-foreground"
                    onClick={() => setPrompt(suggestion)}
                  >
                    {suggestion}
                  </Button>
                ))}
              </div>
            )}

            {error && (
              <div
                className="mt-4 rounded-lg border border-(--red)/35 bg-(--red)/8 px-3 py-2 text-xs leading-relaxed text-(--red)"
                role="alert"
              >
                {error}
              </div>
            )}

            <footer className="mt-5 flex flex-wrap items-center gap-2 border-t border-border pt-4">
              <Button
                type="button"
                size="sm"
                onClick={submit}
                disabled={!prompt.trim() || phase === "generating"}
              >
                {phase === "generating" ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <Sparkles />
                )}
                {phase === "generating"
                  ? "Generating audio…"
                  : "Generate audio"}
              </Button>
              <span className="text-[0.6875rem] text-muted-foreground">
                Uses your ElevenLabs account.
              </span>
            </footer>
      </div>
    </aside>
  );
}
