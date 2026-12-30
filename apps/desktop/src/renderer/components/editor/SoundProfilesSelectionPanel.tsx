"use client";

import { Field, FieldLabel } from "@composer/ui/components/field";
import { Button } from "@composer/ui/components/button";
import { Slider } from "@composer/ui/components/slider";
import {
  DEFAULT_FINETUNE_STRENGTH,
  MAX_FINETUNE_STRENGTH,
  MIN_FINETUNE_STRENGTH,
} from "../../../shared/music-finetune-constants";
import type {
  MusicFinetune,
  MusicFinetuneSelection,
} from "../../../shared/music-finetune-schema";
import type { SoundProfileStrengthSaveState } from "./sound-profiles-ui";

export function SoundProfilesSelectionPanel({
  selection,
  selectedProfile,
  strength,
  strengthSaveState,
  onClearSelection,
  onStrengthChange,
}: {
  selection: MusicFinetuneSelection;
  selectedProfile: MusicFinetune | undefined;
  strength: number;
  strengthSaveState: SoundProfileStrengthSaveState;
  onClearSelection: () => void;
  onStrengthChange: (value: number) => void;
}) {
  return (
    <div className="mt-4 rounded-md border border-border bg-(--surface-control)/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs">
          <p className="font-medium">Selected for generation</p>
          <p className="mt-1 text-muted-foreground">
            {selectedProfile?.name ?? selection.finetuneId} · strength{" "}
            {selection.strength.toFixed(2)}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onClearSelection}
        >
          Clear selection
        </Button>
      </div>
      <Field className="mt-3">
        <FieldLabel>Profile strength</FieldLabel>
        <Slider
          min={MIN_FINETUNE_STRENGTH}
          max={MAX_FINETUNE_STRENGTH}
          step={0.05}
          value={[strength]}
          onValueChange={(values) =>
            onStrengthChange(values[0] ?? DEFAULT_FINETUNE_STRENGTH)
          }
          aria-label="Sound profile strength"
          aria-valuetext={`${strength.toFixed(2)}`}
          disabled={strengthSaveState === "saving"}
        />
      </Field>
      {strengthSaveState === "saving" && (
        <p className="mt-2 text-xs text-muted-foreground" role="status">
          Saving strength…
        </p>
      )}
      {strengthSaveState === "error" && (
        <p className="mt-2 text-xs text-danger" role="alert">
          Could not save strength. Try again.
        </p>
      )}
    </div>
  );
}
