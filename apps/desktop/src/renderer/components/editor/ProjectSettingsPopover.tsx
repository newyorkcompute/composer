"use client";

import {
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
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
import { useProjectStore } from "@/hooks/useProjectStore";
import { scaleLabel } from "@/lib/music/scale-labels";
import {
  NOTE_NAMES,
  SCALE_NAMES,
  type NoteName,
  type ScaleName,
} from "@/lib/project";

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
  const tempoId = `${fieldId}-tempo`;
  const meterBeatsId = `${fieldId}-meter-beats`;
  const meterUnitId = `${fieldId}-meter-unit`;
  const keyId = `${fieldId}-key`;
  const scaleId = `${fieldId}-scale`;
  const lengthId = `${fieldId}-length`;
  const [tempoDraft, setTempoDraft] = useState(String(project.tempo));
  const [meterBeatsDraft, setMeterBeatsDraft] = useState(
    String(project.timeSignature.beatsPerBar),
  );
  const [meterUnitDraft, setMeterUnitDraft] = useState(
    String(project.timeSignature.beatUnit),
  );
  const [lengthDraft, setLengthDraft] = useState(String(project.lengthBars));
  const skipBlurCommitRef = useRef(false);

  useEffect(() => {
    setTempoDraft(String(project.tempo));
  }, [project.tempo]);

  useEffect(() => {
    setMeterBeatsDraft(String(project.timeSignature.beatsPerBar));
    setMeterUnitDraft(String(project.timeSignature.beatUnit));
  }, [project.timeSignature.beatUnit, project.timeSignature.beatsPerBar]);

  useEffect(() => {
    setLengthDraft(String(project.lengthBars));
  }, [project.lengthBars]);

  const commitTempo = () => {
    const parsed = parseFloat(tempoDraft);
    if (!Number.isFinite(parsed)) {
      setTempoDraft(String(project.tempo));
      return;
    }
    dispatch({ type: "SET_TEMPO", tempo: parsed });
  };

  const commitLength = () => {
    const parsed = parseFloat(lengthDraft);
    if (!Number.isFinite(parsed)) {
      setLengthDraft(String(project.lengthBars));
      return;
    }
    dispatch({ type: "SET_LENGTH_BARS", lengthBars: parsed });
  };

  const commitTimeSignature = () => {
    const beatsPerBar = Number.parseInt(meterBeatsDraft, 10);
    const beatUnit = Number.parseInt(meterUnitDraft, 10);
    if (
      !Number.isFinite(beatsPerBar) ||
      !Number.isFinite(beatUnit) ||
      beatsPerBar < 1 ||
      beatsPerBar > 32 ||
      beatUnit < 1 ||
      beatUnit > 32
    ) {
      setMeterBeatsDraft(String(project.timeSignature.beatsPerBar));
      setMeterUnitDraft(String(project.timeSignature.beatUnit));
      return;
    }
    dispatch({
      type: "SET_TIME_SIGNATURE",
      timeSignature: { beatsPerBar, beatUnit },
    });
  };

  const handleTempoBlur = () => {
    if (skipBlurCommitRef.current) {
      skipBlurCommitRef.current = false;
      return;
    }
    commitTempo();
  };

  const handleLengthBlur = () => {
    if (skipBlurCommitRef.current) {
      skipBlurCommitRef.current = false;
      return;
    }
    commitLength();
  };

  const discardNumberDrafts = () => {
    skipBlurCommitRef.current = true;
    setTempoDraft(String(project.tempo));
    setMeterBeatsDraft(String(project.timeSignature.beatsPerBar));
    setMeterUnitDraft(String(project.timeSignature.beatUnit));
    setLengthDraft(String(project.lengthBars));
  };

  const handleNumberKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.currentTarget.blur();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      discardNumberDrafts();
      event.currentTarget.blur();
    }
  };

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
            <div className="grid gap-1">
              <label htmlFor={tempoId} className="text-xs text-muted-foreground">
                Tempo
              </label>
              <div className="flex items-center gap-1.5">
                <Input
                  id={tempoId}
                  type="number"
                  inputMode="decimal"
                  min={20}
                  max={300}
                  step={1}
                  mono
                  numeric
                  value={tempoDraft}
                  onChange={(event) => setTempoDraft(event.target.value)}
                  onBlur={handleTempoBlur}
                  onKeyDown={handleNumberKeyDown}
                  aria-label="Tempo in BPM"
                />
                <span className="shrink-0 text-xs text-muted-foreground">BPM</span>
              </div>
            </div>

            <div className="grid gap-1">
              <span className="text-xs text-muted-foreground">Time signature</span>
              <div className="flex items-center gap-1.5">
                <Input
                  id={meterBeatsId}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={32}
                  step={1}
                  mono
                  numeric
                  value={meterBeatsDraft}
                  onChange={(event) => setMeterBeatsDraft(event.target.value)}
                  onBlur={() => {
                    if (skipBlurCommitRef.current) {
                      skipBlurCommitRef.current = false;
                      return;
                    }
                    commitTimeSignature();
                  }}
                  onKeyDown={handleNumberKeyDown}
                  aria-label="Beats per bar"
                />
                <span className="shrink-0 text-xs text-muted-foreground">/</span>
                <Input
                  id={meterUnitId}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={32}
                  step={1}
                  mono
                  numeric
                  value={meterUnitDraft}
                  onChange={(event) => setMeterUnitDraft(event.target.value)}
                  onBlur={() => {
                    if (skipBlurCommitRef.current) {
                      skipBlurCommitRef.current = false;
                      return;
                    }
                    commitTimeSignature();
                  }}
                  onKeyDown={handleNumberKeyDown}
                  aria-label="Beat unit"
                />
              </div>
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

            <div className="grid gap-1">
              <label htmlFor={lengthId} className="text-xs text-muted-foreground">
                Length
              </label>
              <div className="flex items-center gap-1.5">
                <Input
                  id={lengthId}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={10000}
                  step={1}
                  mono
                  numeric
                  value={lengthDraft}
                  onChange={(event) => setLengthDraft(event.target.value)}
                  onBlur={handleLengthBlur}
                  onKeyDown={handleNumberKeyDown}
                  aria-label="Project length in bars"
                />
                <span className="shrink-0 text-xs text-muted-foreground">bars</span>
              </div>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
