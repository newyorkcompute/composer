"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { ArrowDown, ArrowUp, Copy, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select-field";
import { Textarea } from "@/components/ui/textarea";
import {
  formatDurationSeconds,
  formatStyleCsv,
  MAX_PLAN_CHUNK_DURATION_MS,
  MIN_PLAN_CHUNK_DURATION_MS,
  parseDurationSecondsInput,
  parseStyleCsv,
  type EditablePlanChunk,
  type PlanChunkFieldError,
  type PlanChunkValidation,
} from "@composer/desktop/shared/composition-plan-editor-model";

interface CompositionPlanChunkEditorProps {
  chunk: EditablePlanChunk;
  index: number;
  totalChunks: number;
  validation?: PlanChunkValidation;
  shouldFocus?: boolean;
  onUpdate: (patch: Partial<EditablePlanChunk>) => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onFocused: () => void;
}

function fieldError(
  validation: PlanChunkValidation | undefined,
  field: PlanChunkFieldError["field"],
): string | undefined {
  return validation?.errors.find((error) => error.field === field)?.message;
}

function durationDraftError(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return "Duration is required.";
  }
  const durationMs = parseDurationSecondsInput(trimmed);
  if (durationMs == null) {
    return "Enter a valid duration in seconds.";
  }
  if (durationMs < MIN_PLAN_CHUNK_DURATION_MS || durationMs > MAX_PLAN_CHUNK_DURATION_MS) {
    return `Duration must be between ${MIN_PLAN_CHUNK_DURATION_MS / 1000}s and ${MAX_PLAN_CHUNK_DURATION_MS / 1000}s.`;
  }
  return null;
}

export function CompositionPlanChunkEditor({
  chunk,
  index,
  totalChunks,
  validation,
  shouldFocus,
  onUpdate,
  onMoveUp,
  onMoveDown,
  onDuplicate,
  onDelete,
  onFocused,
}: CompositionPlanChunkEditorProps) {
  const textRef = useRef<HTMLTextAreaElement>(null);
  const durationRef = useRef<HTMLInputElement>(null);
  const headingId = useId();
  const [durationDraft, setDurationDraft] = useState(() =>
    formatDurationSeconds(chunk.durationMs),
  );
  const [durationFocused, setDurationFocused] = useState(false);
  const [localDurationError, setLocalDurationError] = useState<string | null>(null);
  const chunkIdRef = useRef(chunk.id);

  useEffect(() => {
    if (!shouldFocus) return;
    textRef.current?.focus();
    onFocused();
  }, [onFocused, shouldFocus]);

  useEffect(() => {
    if (chunk.id !== chunkIdRef.current) {
      chunkIdRef.current = chunk.id;
      setDurationDraft(formatDurationSeconds(chunk.durationMs));
      setLocalDurationError(null);
      return;
    }
    if (!durationFocused) {
      setDurationDraft(formatDurationSeconds(chunk.durationMs));
      setLocalDurationError(null);
    }
  }, [chunk.durationMs, chunk.id, durationFocused]);

  const commitDurationDraft = useCallback(() => {
    const error = durationDraftError(durationDraft);
    if (error) {
      setLocalDurationError(error);
      return false;
    }
    const durationMs = parseDurationSecondsInput(durationDraft);
    if (durationMs == null) {
      setLocalDurationError("Enter a valid duration in seconds.");
      return false;
    }
    setLocalDurationError(null);
    if (durationMs !== chunk.durationMs) {
      onUpdate({ durationMs });
    }
    return true;
  }, [chunk.durationMs, durationDraft, onUpdate]);

  const handleDurationKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      if (commitDurationDraft()) {
        durationRef.current?.blur();
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setDurationDraft(formatDurationSeconds(chunk.durationMs));
      setLocalDurationError(null);
      durationRef.current?.blur();
    }
  };

  const schemaDurationError =
    fieldError(validation, "durationSeconds") ??
    fieldError(validation, "durationMs");
  const durationError = localDurationError ?? schemaDurationError;
  const durationErrorId = `${headingId}-duration-error`;

  return (
    <section
      className="editor-plan-chunk"
      aria-labelledby={headingId}
    >
      <header className="editor-plan-chunk-header">
        <h4 id={headingId} className="editor-plan-chunk-title">
          Section {index + 1}
        </h4>
        <div className="editor-plan-chunk-actions">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Move section ${index + 1} up`}
            disabled={index === 0}
            onClick={onMoveUp}
          >
            <ArrowUp size={14} />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Move section ${index + 1} down`}
            disabled={index >= totalChunks - 1}
            onClick={onMoveDown}
          >
            <ArrowDown size={14} />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Duplicate section ${index + 1}`}
            disabled={totalChunks >= 30}
            onClick={onDuplicate}
          >
            <Copy size={14} />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Delete section ${index + 1}`}
            disabled={totalChunks <= 1}
            onClick={onDelete}
          >
            <Trash2 size={14} />
          </Button>
        </div>
      </header>

      <div className="editor-plan-chunk-fields">
        <label className="editor-plan-field">
          <span>Section label, lyrics, and cues</span>
          <Textarea
            ref={textRef}
            value={chunk.text}
            rows={4}
            aria-invalid={fieldError(validation, "text") ? true : undefined}
            aria-describedby={
              fieldError(validation, "text") ? `${headingId}-text-error` : undefined
            }
            onChange={(event) => onUpdate({ text: event.target.value })}
          />
          {fieldError(validation, "text") && (
            <span id={`${headingId}-text-error`} className="editor-plan-field-error">
              {fieldError(validation, "text")}
            </span>
          )}
        </label>

        <label className="editor-plan-field">
          <span>Duration (seconds)</span>
          <Input
            ref={durationRef}
            type="text"
            inputMode="decimal"
            value={durationDraft}
            aria-invalid={durationError ? true : undefined}
            aria-describedby={
              durationError
                ? durationErrorId
                : `${headingId}-duration-hint`
            }
            onFocus={() => setDurationFocused(true)}
            onBlur={() => {
              setDurationFocused(false);
              commitDurationDraft();
            }}
            onChange={(event) => {
              setDurationDraft(event.target.value);
              if (localDurationError) {
                setLocalDurationError(null);
              }
            }}
            onKeyDown={handleDurationKeyDown}
          />
          <span id={`${headingId}-duration-hint`} className="editor-plan-field-hint">
            {chunk.durationMs.toLocaleString()} ms
          </span>
          {durationError && (
            <span id={durationErrorId} className="editor-plan-field-error">
              {durationError}
            </span>
          )}
        </label>

        <label className="editor-plan-field">
          <span>Positive styles</span>
          <Input
            type="text"
            value={formatStyleCsv(chunk.positiveStyles)}
            aria-invalid={fieldError(validation, "positiveStyles") ? true : undefined}
            onChange={(event) =>
              onUpdate({ positiveStyles: parseStyleCsv(event.target.value) })
            }
          />
          {fieldError(validation, "positiveStyles") && (
            <span className="editor-plan-field-error">
              {fieldError(validation, "positiveStyles")}
            </span>
          )}
        </label>

        <label className="editor-plan-field">
          <span>Negative styles</span>
          <Input
            type="text"
            value={formatStyleCsv(chunk.negativeStyles ?? [])}
            aria-invalid={fieldError(validation, "negativeStyles") ? true : undefined}
            onChange={(event) =>
              onUpdate({ negativeStyles: parseStyleCsv(event.target.value) })
            }
          />
          {fieldError(validation, "negativeStyles") && (
            <span className="editor-plan-field-error">
              {fieldError(validation, "negativeStyles")}
            </span>
          )}
        </label>

        <label className="editor-plan-field">
          <span>Context adherence</span>
          <SelectField
            value={chunk.contextAdherence ?? ""}
            aria-label={`Context adherence for section ${index + 1}`}
            onChange={(event) => {
              const value = event.target.value;
              onUpdate({
                contextAdherence:
                  value === "low" || value === "medium" || value === "high"
                    ? value
                    : undefined,
              });
            }}
          >
            <option value="">Default</option>
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </SelectField>
        </label>
      </div>
    </section>
  );
}
