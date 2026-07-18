"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import {
  Send,
  Sparkles,
  Check,
  X,
  RefreshCw,
  Loader2,
  Music2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { PanelResizeSeparator } from "./PanelResizeSeparator";
import { useProjectStore } from "@/hooks/useProjectStore";
import {
  buildCompactProjectContext,
  createMessage,
  DEFAULT_PROMPT,
  DEFAULT_SUGGESTIONS,
  fetchComposerPlan,
  intentFromPlan,
  NoMidiTrackError,
  resolveIntent,
  runLocalAgent,
  type ComposerMessage,
} from "@/lib/agent/intent";
import { cn } from "@/lib/utils";

interface ComposerPanelProps {
  hidden?: boolean;
  onClose?: () => void;
  onGenerateMusic: (prompt: string) => Promise<string>;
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

export function ComposerPanel({
  hidden,
  onClose,
  onGenerateMusic,
  desktopWidth,
  onDesktopWidthPreview,
  onDesktopWidthChange,
  desktopWidthBounds,
  mobileHeight,
  onMobileHeightPreview,
  onMobileHeightChange,
  mobileHeightBounds,
  layoutBreakpoint,
}: ComposerPanelProps) {
  const { store, dispatch } = useProjectStore();
  const [messages, setMessages] = useState<ComposerMessage[]>([
    createMessage(
      "assistant",
      "Describe what you want in the selected bars. Try the drop pack suggestion to preview three takes.",
    ),
  ]);
  const [prompt, setPrompt] = useState(DEFAULT_PROMPT);
  const [refineText, setRefineText] = useState("");
  const [isPending, setIsPending] = useState(false);
  const [pendingLabel, setPendingLabel] = useState("Planning preview…");
  const [plannerNotice, setPlannerNotice] = useState<string | null>(null);
  const submitLock = useRef(false);
  const [isNarrowLayout, setIsNarrowLayout] = useState(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia(`(max-width: ${layoutBreakpoint}px)`);
    const updateLayout = () => setIsNarrowLayout(mediaQuery.matches);
    updateLayout();
    mediaQuery.addEventListener("change", updateLayout);
    return () => mediaQuery.removeEventListener("change", updateLayout);
  }, [layoutBreakpoint]);

  const barRange = store.committed.selection.barRange;
  const scopeLabel = barRange
    ? `Bars ${barRange.startBar + 1}–${barRange.endBar}`
    : "Full project";
  const selectedTracks = store.committed.selection.trackIds.flatMap((id) => {
    const track = store.committed.tracks.find((t) => t.id === id);
    return track ? [{ id, name: track.name }] : [];
  });

  const handleSubmit = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || submitLock.current || isPending) return;

      submitLock.current = true;
      setIsPending(true);
      setPendingLabel("Planning preview…");
      setPlannerNotice(null);

      const userMsg = createMessage("user", trimmed);
      setMessages((m) => [...m, userMsg]);

      try {
        const context = buildCompactProjectContext(store.committed);
        const plan = await fetchComposerPlan(trimmed, context);
        const intent = plan
          ? intentFromPlan(plan, store)
          : resolveIntent(trimmed, store);

        if (!plan) {
          setPlannerNotice(
            "Desktop planner unavailable — using local intent matching.",
          );
        }

        const hadPreview = !!store.preview;
        const result = runLocalAgent(intent, store);

        dispatch({
          type: "START_PREVIEW",
          transaction: result.transaction,
        });

        const replaceNotice = hadPreview
          ? " Replaced the previous preview (generated from committed project, not the visible preview)."
          : "";
        setMessages((m) => [
          ...m,
          createMessage("assistant", `${intent.reply}${replaceNotice}`, intent.tool),
        ]);
      } catch (error) {
        const message =
          error instanceof NoMidiTrackError
            ? error.message
            : error instanceof Error
              ? error.message
              : "Generation failed.";
        setMessages((m) => [...m, createMessage("assistant", message)]);
      } finally {
        setIsPending(false);
        submitLock.current = false;
      }
    },
    [dispatch, isPending, store],
  );

  const handleGenerateMusic = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || submitLock.current || isPending) return;

      submitLock.current = true;
      setIsPending(true);
      setPendingLabel("Generating instrumental audio…");
      setPlannerNotice(null);
      setMessages((messages) => [
        ...messages,
        createMessage("user", trimmed),
      ]);

      try {
        const message = await onGenerateMusic(trimmed);
        setMessages((messages) => [
          ...messages,
          createMessage("assistant", message),
        ]);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Music generation failed.";
        setMessages((messages) => [
          ...messages,
          createMessage("assistant", message),
        ]);
      } finally {
        setIsPending(false);
        submitLock.current = false;
      }
    },
    [isPending, onGenerateMusic],
  );

  const handleApply = () => dispatch({ type: "APPLY_PREVIEW" });
  const handleReject = () => {
    dispatch({ type: "REJECT_PREVIEW" });
    setMessages((m) => [...m, createMessage("assistant", "Preview rejected.")]);
  };

  const handleRefine = () => {
    if (!refineText.trim() || isPending) return;
    void handleSubmit(refineText);
    setRefineText("");
  };

  const preview = store.preview;
  const activeTake = preview?.takes.find((t) => t.id === preview.activeTakeId);

  return (
    <aside
      className="editor-composer"
      aria-label="Composer assistant"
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
        label="Resize Composer panel. Drag left to widen, right to narrow. Double-click to reset."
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
        label="Resize Composer panel. Drag up to expand, down to shrink. Double-click to reset."
        hidden={!isNarrowLayout}
      />

      <header className="editor-composer-header">
        <Sparkles size={16} className="text-muted-foreground" aria-hidden />
        <h2 className="text-sm font-semibold">Composer</h2>
        {onClose && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="ml-auto"
            onClick={onClose}
            aria-label="Hide Composer"
          >
            <X size={14} />
          </Button>
        )}
      </header>

      <div className="editor-composer-scope">
        <div className="editor-composer-scope-header">
          <span>Scope</span>
          <strong>{scopeLabel}</strong>
        </div>
        <div className="editor-composer-scope-chips">
          <Badge variant="secondary" className="editor-composer-chip">
            {scopeLabel}
          </Badge>
          {selectedTracks.map((track) => (
            <Badge key={track.id} variant="outline" className="editor-composer-chip">
              {track.name}
            </Badge>
          ))}
        </div>
      </div>

      {plannerNotice && (
        <p className="px-3 py-2 text-[0.6875rem] text-(--yellow) border-b border-border">
          {plannerNotice}
        </p>
      )}

      <ScrollArea className="editor-composer-messages">
        <div className="flex flex-col gap-2 px-4 py-3" role="log" aria-live="polite">
          {messages.map((msg) => (
            <div key={msg.id} className={cn("editor-message", `editor-message-${msg.role}`)}>
              <p className="text-xs leading-relaxed">{msg.content}</p>
              {msg.tool && (
                <span className="font-mono text-[0.6875rem] text-muted-foreground">{msg.tool}</span>
              )}
            </div>
          ))}
          {isPending && (
            <div className="editor-message editor-message-assistant flex items-center gap-2">
              <Loader2 size={12} className="animate-spin" aria-hidden />
              <p className="text-xs text-muted-foreground">{pendingLabel}</p>
            </div>
          )}
        </div>
      </ScrollArea>

      <div className="editor-composer-suggestions">
        {DEFAULT_SUGGESTIONS.map((s) => (
          <Button
            key={s}
            type="button"
            variant="outline"
            size="xs"
            className="h-auto rounded-md px-2 py-1 text-[0.6875rem] font-normal text-muted-foreground"
            disabled={isPending}
            onClick={() => {
              setPrompt(s);
              void handleSubmit(s);
            }}
          >
            {s}
          </Button>
        ))}
      </div>

      {preview && (
        <div className="editor-preview-controls">
          <div className="editor-preview-header">
            <span>Preview</span>
            <strong>{activeTake?.name ?? "Take"}</strong>
          </div>
          <div className="mb-3 flex gap-1">
            {preview.takes.map((take, index) => (
              <Button
                key={take.id}
                type="button"
                variant={take.id === preview.activeTakeId ? "default" : "outline"}
                size="icon-sm"
                onClick={() => dispatch({ type: "SET_ACTIVE_TAKE", takeId: take.id })}
                aria-pressed={take.id === preview.activeTakeId}
                title={take.name}
                disabled={isPending}
              >
                {String.fromCharCode(65 + index)}
              </Button>
            ))}
          </div>
          {activeTake?.description && (
            <p className="mb-2 text-xs text-muted-foreground">{activeTake.description}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              onClick={handleApply}
              disabled={isPending}
            >
              <Check size={14} />
              Apply
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleReject}
              disabled={isPending}
            >
              <X size={14} />
              Reject
            </Button>
          </div>
          <div className="mt-2 flex gap-2">
            <Input
              type="text"
              value={refineText}
              onChange={(e) => setRefineText(e.target.value)}
              placeholder="New prompt (replaces preview)…"
              className="h-8 flex-1 text-xs"
              disabled={isPending}
              onKeyDown={(e) => e.key === "Enter" && handleRefine()}
            />
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={handleRefine}
              disabled={isPending}
              aria-label="Refine preview"
            >
              <RefreshCw size={14} />
            </Button>
          </div>
        </div>
      )}

      <form
        className="editor-composer-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!prompt.trim() || isPending) return;
          void handleSubmit(prompt);
        }}
      >
        <Textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Ask Composer to generate…"
          className="min-h-16 resize-none text-sm"
          rows={3}
          aria-label="Composer prompt"
          disabled={isPending}
        />
        <Button
          type="submit"
          className="w-full"
          disabled={isPending || !prompt.trim()}
        >
          {isPending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
          {isPending ? "Planning…" : "Generate preview"}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="w-full"
          disabled={isPending || !prompt.trim()}
          onClick={() => void handleGenerateMusic(prompt)}
        >
          {isPending ? <Loader2 size={14} className="animate-spin" /> : <Music2 size={14} />}
          Generate audio layer
        </Button>
      </form>
    </aside>
  );
}
