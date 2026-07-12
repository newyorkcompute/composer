"use client";

import { useState, useCallback, useRef } from "react";
import { Send, Sparkles, Check, X, RefreshCw, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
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

export function ComposerPanel() {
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
  const [plannerNotice, setPlannerNotice] = useState<string | null>(null);
  const submitLock = useRef(false);

  const barRange = store.committed.selection.barRange;
  const scopeLabel = barRange
    ? `Bars ${barRange.startBar + 1}–${barRange.endBar}`
    : "Full project";

  const handleSubmit = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || submitLock.current || isPending) return;

      submitLock.current = true;
      setIsPending(true);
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
          setPlannerNotice("Server planner unavailable — using local intent matching.");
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
    <aside className="editor-composer" aria-label="Composer assistant">
      <header className="editor-composer-header">
        <Sparkles size={16} className="text-muted-foreground" aria-hidden />
        <h2 className="text-sm font-semibold">Composer</h2>
      </header>

      <div className="editor-composer-scope">
        <Badge variant="secondary" className="text-[10px]">
          {scopeLabel}
        </Badge>
        {store.committed.selection.trackIds.map((id) => {
          const track = store.committed.tracks.find((t) => t.id === id);
          return track ? (
            <Badge key={id} variant="outline" className="text-[10px]">
              {track.name}
            </Badge>
          ) : null;
        })}
      </div>

      {plannerNotice && (
        <p className="px-3 py-2 text-[10px] text-[var(--yellow)] border-b border-border">
          {plannerNotice}
        </p>
      )}

      <ScrollArea className="editor-composer-messages">
        <div className="flex flex-col gap-2 px-4 py-3" role="log" aria-live="polite">
          {messages.map((msg) => (
            <div key={msg.id} className={cn("editor-message", `editor-message-${msg.role}`)}>
              <p className="text-xs leading-relaxed">{msg.content}</p>
              {msg.tool && (
                <span className="font-mono text-[10px] text-muted-foreground">{msg.tool}</span>
              )}
            </div>
          ))}
          {isPending && (
            <div className="editor-message editor-message-assistant flex items-center gap-2">
              <Loader2 size={12} className="animate-spin" aria-hidden />
              <p className="text-xs text-muted-foreground">Planning preview…</p>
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
            className="h-auto rounded-md px-2 py-1 text-[10px] font-normal text-muted-foreground"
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
          <p className="mb-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            Preview takes
          </p>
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
      </form>
    </aside>
  );
}
