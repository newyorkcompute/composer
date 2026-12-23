"use client";

import {
  isValidElement,
  useId,
  useRef,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { SelectField } from "@/components/ui/select-field";
import { useDraftValue } from "@/hooks/useDraftValue";
import { useProjectStore } from "@/hooks/useProjectStore";
import { scaleLabel } from "@/lib/music/scale-labels";
import {
  NOTE_NAMES,
  SCALE_NAMES,
  type NoteName,
  type ScaleName,
} from "@/lib/project";

function ProjectNumberField({
  label,
  ariaLabel,
  unit,
  inputMode,
  min,
  max,
  saved,
  onCommit,
}: {
  label: string;
  ariaLabel: string;
  unit: string;
  inputMode: "decimal" | "numeric";
  min: number;
  max: number;
  saved: number;
  onCommit: (value: number) => void;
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
          onChange={(event) => setDraft(event.target.value)}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          aria-label={ariaLabel}
        />
        <span className="shrink-0 text-xs text-muted-foreground">{unit}</span>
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
  const scaleId = `${fieldId}-scale`;

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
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
      <PopoverContent
        align="center"
        side="bottom"
        sideOffset={8}
        editor="project"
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
              saved={project.tempo}
              onCommit={(tempo) => dispatch({ type: "SET_TEMPO", tempo })}
            />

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
                  dispatch({ type: "SET_KEY", key: event.target.value as NoteName })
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
                  dispatch({ type: "SET_SCALE", scale: event.target.value as ScaleName })
                }
              >
                {SCALE_NAMES.map((scale) => (
                  <option key={scale} value={scale}>
                    {scaleLabel(scale)}
                  </option>
                ))}
              </SelectField>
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
      </PopoverContent>
    </Popover>
  );
}
