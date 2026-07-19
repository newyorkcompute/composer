"use client";

import { useEffect, useRef, useState } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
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

export type AudioGenerationPhase = "ready" | "generating";

interface AudioGenerationDialogProps {
  open: boolean;
  trackName: string;
  barRange: BarRange;
  musicLengthMs: number;
  wasClamped: boolean;
  phase: AudioGenerationPhase;
  error: string | null;
  onOpenChange: (open: boolean) => void;
  onGenerate: (prompt: string) => void;
}

const PROMPT_SUGGESTIONS = [
  "Warm atmospheric pad with subtle movement",
  "Percussive electronic texture with a clean ending",
  "Cinematic riser that builds tension",
] as const;

export function AudioGenerationDialog({
  open,
  trackName,
  barRange,
  musicLengthMs,
  wasClamped,
  phase,
  error,
  onOpenChange,
  onGenerate,
}: AudioGenerationDialogProps) {
  const [prompt, setPrompt] = useState("");
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const rangeKey = `${trackName}:${barRange.startBar}:${barRange.endBar}`;

  useEffect(() => {
    if (!open) return;
    setPrompt("");
  }, [open, rangeKey]);

  const submit = () => {
    const trimmed = prompt.trim();
    if (!trimmed || phase === "generating") return;
    onGenerate(trimmed);
  };

  const seconds = Math.round(musicLengthMs / 1_000);
  const rangeLabel = `Bars ${barRange.startBar + 1}–${barRange.endBar}`;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-60 bg-black/65 backdrop-blur-[2px]" />
        <DialogPrimitive.Content
          className="fixed left-1/2 top-1/2 z-60 w-[min(36rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border bg-(--surface-floating) text-foreground shadow-(--shadow-floating) outline-none"
          aria-describedby="audio-generation-description"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            promptRef.current?.focus();
          }}
        >
          <header className="flex items-start gap-3 border-b border-border px-5 py-4">
            <div className="rounded-lg border border-border bg-(--surface-control) p-2 text-(--pink)">
              <Sparkles size={17} aria-hidden />
            </div>
            <div className="min-w-0">
              <DialogPrimitive.Title className="text-sm font-semibold">
                Generate audio here
              </DialogPrimitive.Title>
              <DialogPrimitive.Description
                id="audio-generation-description"
                className="mt-0.5 text-xs leading-relaxed text-muted-foreground"
              >
                Create an audio layer for this exact timeline range.
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="ml-auto"
                aria-label="Close audio generation"
              >
                <X size={14} />
              </Button>
            </DialogPrimitive.Close>
          </header>

          <div className="p-5">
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
              <Badge variant="outline">ElevenLabs · Music v2</Badge>
            </div>

            {wasClamped && (
              <p className="mt-3 text-xs text-(--yellow)">
                This generation is capped at 30 seconds for the initial integration.
              </p>
            )}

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
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
