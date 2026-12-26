"use client";

import {
  parseTimeSignature,
  TIME_SIGNATURE_LABELS,
  timeSignatureLabel,
} from "@composer/song/time-signature";
import {
  isValidElement,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Button } from "@composer/ui/components/button";
import { Checkbox } from "@composer/ui/components/checkbox";
import { Input } from "@composer/ui/components/input";
import {
  Popover,
  PopoverTitle,
  PopoverTrigger,
} from "@composer/ui/components/popover";
import { ProjectSettingsPopoverContent } from "@/components/ui/editor-overlays";
import { SelectField } from "@composer/ui/components/select-field";
import { useDraftValue } from "@/hooks/useDraftValue";
import { useProjectStore } from "@/hooks/useProjectStore";
import { useTapTempo } from "@/hooks/useTapTempo";
import { scaleLabel } from "@composer/song/scale-labels";
import {
  NOTE_NAMES,
  SCALE_NAMES,
  type NoteName,
  type ScaleName,
} from "@composer/song";

function ProjectNumberField({
  label,
  ariaLabel,
  unit,
  inputMode,
  min,
  max,
  saved,
  onCommit,
  onEdit,
  children,
}: {
  label: string;
  ariaLabel: string;
  unit: string;
  inputMode: "decimal" | "numeric";
  min: number;
  max: number;
  saved: number;
  onCommit: (value: number) => void;
  /** Called when the user types a value, or drops it with Escape. */
  onEdit?: () => void;
  /** Shown after the unit. */
  children?: ReactNode;
}) {
  const id = useId();
  const { value, setDraft, clearDraft } = useDraftValue(String(saved));
  const skipBlurCommitRef = useRef(false);

  const handleBlur = () => {
    clearDraft();
    const parsed = parseFloat(value);
    if (!skipBlurCommitRef.current && Number.isFinite(parsed)) onCommit(parsed);
    skipBlurCommitRef.current = false;
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" && event.key !== "Escape") return;
    if (event.key === "Escape") {
      event.preventDefault();
      skipBlurCommitRef.current = true;
      onEdit?.();
    }
    event.currentTarget.blur();
  };

  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </label>
      <div className="flex items-center gap-1.5">
        <Input
          id={id}
          type="number"
          inputMode={inputMode}
          min={min}
          max={max}
          step={1}
          mono
          numeric
          value={value}
          onChange={(event) => {
            onEdit?.();
            setDraft(event.target.value);
          }}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          aria-label={ariaLabel}
        />
        <span className="shrink-0 text-xs text-muted-foreground">{unit}</span>
        {children}
      </div>
    </div>
  );
}

interface ProjectSettingsPopoverProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: ReactNode;
}

export function ProjectSettingsPopover({
  open,
  onOpenChange,
  trigger,
}: ProjectSettingsPopoverProps) {
  const { project, dispatch } = useProjectStore();
  const fieldId = useId();
  const keyId = `${fieldId}-key`;
  const moveHintId = `${fieldId}-move-hint`;
  const [movesMusic, setMovesMusic] = useState(false);
  const scaleId = `${fieldId}-scale`;
  const timeSignatureId = `${fieldId}-time-signature`;
  const currentTimeSignature = timeSignatureLabel(project.timeSignature);
  // One from a MIDI file may not be on the list.
  const timeSignatures = [...new Set<string>([...TIME_SIGNATURE_LABELS, currentTimeSignature])];
  const tapTempo = useTapTempo((tempo) => dispatch({ type: "SET_TEMPO", tempo }));

  const changeKey = (change: { key: NoteName } | { scale: ScaleName }) => {
    if (movesMusic) {
      dispatch({ type: "MOVE_TO_KEY", key: project.key, scale: project.scale, ...change });
    } else if ("key" in change) {
      dispatch({ type: "SET_KEY", key: change.key });
    } else {
      dispatch({ type: "SET_SCALE", scale: change.scale });
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) tapTempo.finish();
    onOpenChange?.(nextOpen);
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      {trigger !== null &&
        (isValidElement(trigger) ? (
          <PopoverTrigger render={trigger} />
        ) : trigger !== undefined ? (
          <PopoverTrigger>{trigger}</PopoverTrigger>
        ) : (
          <PopoverTrigger
            variant="readout"
            size="readout"
            aria-label="Project settings"
          >
            <span className="truncate">
              {project.key} {scaleLabel(project.scale)}
            </span>
          </PopoverTrigger>
        ))}
      <ProjectSettingsPopoverContent
        align="center"
        side="bottom"
        sideOffset={8}
      >
        <div className="space-y-3">
          <PopoverTitle>
            Project settings
          </PopoverTitle>
          <div className="grid gap-3">
            <ProjectNumberField
              label="Tempo"
              ariaLabel="Tempo in BPM"
              unit="BPM"
              inputMode="decimal"
              min={20}
              max={300}
              saved={tapTempo.tempo ?? project.tempo}
              onCommit={(tempo) => dispatch({ type: "SET_TEMPO", tempo })}
              onEdit={tapTempo.cancel}
            >
              <Button
                type="button"
                variant="secondary"
                size="sm"
                title="Tap along with the beat, at least 4 times"
                aria-label="Tap tempo"
                // Pressing is closer to the beat than letting go.
                onPointerDown={(event) => {
                  if (event.button === 0) tapTempo.tap(event.timeStamp);
                }}
                // A click without a pointer comes from the keyboard.
                onClick={(event) => {
                  if (event.detail === 0) tapTempo.tap(event.timeStamp);
                }}
              >
                Tap
              </Button>
            </ProjectNumberField>

            <div className="grid gap-1">
              <label htmlFor={timeSignatureId} className="text-xs text-muted-foreground">
                Time signature
              </label>
              <SelectField
                id={timeSignatureId}
                size="sm"
                className="h-8 w-full"
                value={currentTimeSignature}
                onChange={(event) => {
                  const timeSignature = parseTimeSignature(event.target.value);
                  if (timeSignature) dispatch({ type: "SET_TIME_SIGNATURE", timeSignature });
                }}
              >
                {timeSignatures.map((label) => (
                  <option key={label} value={label}>
                    {label}
                  </option>
                ))}
              </SelectField>
            </div>

            <div className="grid gap-1">
              <label htmlFor={keyId} className="text-xs text-muted-foreground">
                Key
              </label>
              <SelectField
                id={keyId}
                size="sm"
                className="h-8 w-full"
                value={project.key}
                onChange={(event) =>
                  changeKey({ key: event.target.value as NoteName })
                }
              >
                {NOTE_NAMES.map((note) => (
                  <option key={note} value={note}>
                    {note}
                  </option>
                ))}
              </SelectField>
            </div>

            <div className="grid gap-1">
              <label htmlFor={scaleId} className="text-xs text-muted-foreground">
                Scale
              </label>
              <SelectField
                id={scaleId}
                size="sm"
                className="h-8 w-full"
                value={project.scale}
                onChange={(event) =>
                  changeKey({ scale: event.target.value as ScaleName })
                }
              >
                {SCALE_NAMES.map((scale) => (
                  <option key={scale} value={scale}>
                    {scaleLabel(scale)}
                  </option>
                ))}
              </SelectField>
            </div>

            <div className="grid gap-1">
              <label className="flex items-center gap-2 text-xs">
                <Checkbox
                  checked={movesMusic}
                  onCheckedChange={setMovesMusic}
                  aria-describedby={moveHintId}
                />
                Move the music to a new key
              </label>
              <p id={moveHintId} className="text-xs text-muted-foreground">
                {movesMusic
                  ? "Notes and audio move, and drums stay."
                  : "Only the name of the key changes."}
              </p>
            </div>

            <ProjectNumberField
              label="Length"
              ariaLabel="Project length in bars"
              unit="bars"
              inputMode="numeric"
              min={1}
              max={10000}
              saved={project.lengthBars}
              onCommit={(lengthBars) =>
                dispatch({ type: "SET_LENGTH_BARS", lengthBars })
              }
            />
          </div>
        </div>
      </ProjectSettingsPopoverContent>
    </Popover>
  );
}
