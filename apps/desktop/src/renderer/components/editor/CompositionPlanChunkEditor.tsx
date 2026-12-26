"use client";

import {
  useId,
  useRef,
  type FocusEvent,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { ArrowDown, ArrowUp, Copy, Trash2 } from "lucide-react";

import { Button } from "@composer/ui/components/button";
import { Input } from "@composer/ui/components/input";
import { SelectField } from "@composer/ui/components/select-field";
import { Textarea } from "@composer/ui/components/textarea";
import {
  formatDurationSeconds,
  formatStyleCsv,
  validateStyleCsvDraft,
  type EditablePlanChunk,
  type PlanChunkValidation,
} from "@composer/desktop/shared/composition-plan-editor-model";
import {
  commitDurationDraft,
  commitStylesDraft,
  durationDraftError,
  fieldError,
} from "./composition-plan-chunk-field-utils";
import { useDraftField, type PlanChunkDraftField } from "./usePlanChunkDraftField";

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

function DraftInputField({
  label,
  draftField,
  inputRef,
  committedHint,
  schemaError,
  errorId,
  hintId,
  onDraftKeyDown,
  onDraftBlur,
  onDraftChange,
  inputMode,
}: {
  label: string;
  draftField: PlanChunkDraftField;
  inputRef: RefObject<HTMLInputElement | null>;
  committedHint?: string;
  schemaError?: string;
  errorId: string;
  hintId?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
  onDraftKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  onDraftBlur: () => void;
  onDraftChange: (value: string) => void;
}) {
  const error = draftField.localError ?? schemaError;

  return (
    <label className="editor-plan-field">
      <span>{label}</span>
      <Input
        ref={inputRef}
        type="text"
        inputMode={inputMode}
        value={draftField.draft}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : hintId}
        onBlur={onDraftBlur}
        onChange={(event) => onDraftChange(event.target.value)}
        onKeyDown={onDraftKeyDown}
      />
      {committedHint && (
        <span id={hintId} className="editor-plan-field-hint">
          {committedHint}
        </span>
      )}
      {error && (
        <span id={errorId} className="editor-plan-field-error">
          {error}
        </span>
      )}
    </label>
  );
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
  const durationRef = useRef<HTMLInputElement>(null);
  const positiveStylesRef = useRef<HTMLInputElement>(null);
  const negativeStylesRef = useRef<HTMLInputElement>(null);
  const focusHandledRef = useRef(false);
  const skipCommitRef = useRef(false);
  const headingId = useId();
  const mountInstanceId = useId();

  const duration = useDraftField(
    formatDurationSeconds(chunk.durationMs),
    (value) => commitDurationDraft(chunk, value, onUpdate),
    durationDraftError,
  );
  const positiveStyles = useDraftField(
    formatStyleCsv(chunk.positiveStyles),
    (value) => commitStylesDraft("positiveStyles", chunk, value, onUpdate),
    validateStyleCsvDraft,
  );
  const negativeStyles = useDraftField(
    formatStyleCsv(chunk.negativeStyles ?? []),
    (value) => commitStylesDraft("negativeStyles", chunk, value, onUpdate),
    validateStyleCsvDraft,
  );

  const handleTextFocus = (event: FocusEvent<HTMLTextAreaElement>) => {
    if (!shouldFocus || focusHandledRef.current) return;
    focusHandledRef.current = true;
    onFocused();
    event.currentTarget.select();
  };

  const handleDraftKeyDown = (
    event: KeyboardEvent<HTMLInputElement>,
    field: PlanChunkDraftField,
    inputRef: RefObject<HTMLInputElement | null>,
  ) => {
    if (event.key === "Enter") {
      event.preventDefault();
      if (field.commitDraft()) inputRef.current?.blur();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      skipCommitRef.current = true;
      field.restoreCommitted();
      inputRef.current?.blur();
    }
  };

  const handleDraftBlur = (field: PlanChunkDraftField) => {
    if (skipCommitRef.current) {
      skipCommitRef.current = false;
      return;
    }
    field.commitDraft();
  };

  return (
    <section
      className="editor-plan-chunk"
      aria-labelledby={headingId}
      data-chunk-id={chunk.id}
      data-chunk-mount={mountInstanceId}
    >
      <header className="editor-plan-chunk-header">
        <h4 id={headingId} className="editor-plan-chunk-title">
          Section {index + 1}
        </h4>
        <div className="editor-plan-chunk-actions">
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move section ${index + 1} up`} disabled={index === 0} onClick={onMoveUp}>
            <ArrowUp size={14} />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move section ${index + 1} down`} disabled={index >= totalChunks - 1} onClick={onMoveDown}>
            <ArrowDown size={14} />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Duplicate section ${index + 1}`} disabled={totalChunks >= 30} onClick={onDuplicate}>
            <Copy size={14} />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Delete section ${index + 1}`} disabled={totalChunks <= 1} onClick={onDelete}>
            <Trash2 size={14} />
          </Button>
        </div>
      </header>

      {chunk.conditioningRef && (
        <p className="editor-plan-field-hint" role="status">
          Conditioned on reference audio
          {chunk.conditionStrength ? ` (${chunk.conditionStrength} strength)` : ""}.
          Conditioning settings are read-only in the plan editor.
        </p>
      )}

      <div className="editor-plan-chunk-fields">
        <label className="editor-plan-field">
          <span>Section label, lyrics, and cues</span>
          <Textarea
            autoFocus={shouldFocus}
            value={chunk.text}
            rows={4}
            aria-invalid={fieldError(validation, "text") ? true : undefined}
            aria-describedby={fieldError(validation, "text") ? `${headingId}-text-error` : undefined}
            onFocus={handleTextFocus}
            onChange={(event) => onUpdate({ text: event.target.value })}
          />
          {fieldError(validation, "text") && (
            <span id={`${headingId}-text-error`} className="editor-plan-field-error">
              {fieldError(validation, "text")}
            </span>
          )}
        </label>

        <DraftInputField
          label="Duration (seconds)"
          draftField={duration}
          inputRef={durationRef}
          inputMode="decimal"
          committedHint={`${chunk.durationMs.toLocaleString()} ms`}
          schemaError={fieldError(validation, "durationSeconds") ?? fieldError(validation, "durationMs")}
          errorId={`${headingId}-duration-error`}
          hintId={`${headingId}-duration-hint`}
          onDraftBlur={() => handleDraftBlur(duration)}
          onDraftChange={(value) => {
            duration.setDraft(value);
            duration.clearLocalError();
          }}
          onDraftKeyDown={(event) => handleDraftKeyDown(event, duration, durationRef)}
        />

        <DraftInputField
          label="Positive styles"
          draftField={positiveStyles}
          inputRef={positiveStylesRef}
          schemaError={fieldError(validation, "positiveStyles")}
          errorId={`${headingId}-positive-styles-error`}
          onDraftBlur={() => handleDraftBlur(positiveStyles)}
          onDraftChange={(value) => {
            positiveStyles.setDraft(value);
            positiveStyles.clearLocalError();
          }}
          onDraftKeyDown={(event) =>
            handleDraftKeyDown(event, positiveStyles, positiveStylesRef)
          }
        />

        <DraftInputField
          label="Negative styles"
          draftField={negativeStyles}
          inputRef={negativeStylesRef}
          schemaError={fieldError(validation, "negativeStyles")}
          errorId={`${headingId}-negative-styles-error`}
          onDraftBlur={() => handleDraftBlur(negativeStyles)}
          onDraftChange={(value) => {
            negativeStyles.setDraft(value);
            negativeStyles.clearLocalError();
          }}
          onDraftKeyDown={(event) =>
            handleDraftKeyDown(event, negativeStyles, negativeStylesRef)
          }
        />

        <div className="editor-plan-field">
          <label htmlFor={`${headingId}-context-adherence`}>
            Context adherence
          </label>
          <SelectField
            id={`${headingId}-context-adherence`}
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
        </div>
      </div>
    </section>
  );
}
