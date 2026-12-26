"use client";

import { Loader2 } from "lucide-react";

import { Button } from "@composer/ui/components/button";
import { Checkbox } from "@composer/ui/components/checkbox";
import { Input } from "@composer/ui/components/input";
import { SelectField } from "@composer/ui/components/select-field";
import { Textarea } from "@composer/ui/components/textarea";
import {
  MUSIC_FINETUNE_CREATE_CONFIRMATION_MESSAGE,
  MUSIC_FINETUNE_TRAINING_DURATION_NOTE,
  MUSIC_FINETUNE_TYPICAL_TRAINING_NOTE,
} from "../../../shared/music-finetune-constants";
import type { CreateFormState } from "./sound-profiles-ui";

export function SoundProfileCreateForm({
  create,
  onFieldChange,
  onCreate,
}: {
  create: CreateFormState;
  onFieldChange: (
    field: keyof CreateFormState,
    value: string | boolean,
  ) => void;
  onCreate: () => void;
}) {
  return (
    <div className="mt-5 border-t border-border pt-4">
      <h3 className="text-sm font-medium">Create sound profile</h3>
      <p className="mt-1 text-xs text-muted-foreground">
        {MUSIC_FINETUNE_TRAINING_DURATION_NOTE}{" "}
        {MUSIC_FINETUNE_TYPICAL_TRAINING_NOTE}
      </p>
      <div className="mt-3 grid gap-2">
        <Input
          value={create.name}
          onChange={(event) => onFieldChange("name", event.target.value)}
          placeholder="Profile name (5–200 characters)"
          aria-label="New profile name"
          disabled={create.isCreating}
        />
        <Input
          value={create.genre}
          onChange={(event) => onFieldChange("genre", event.target.value)}
          placeholder="Primary genre"
          aria-label="Primary genre"
          disabled={create.isCreating}
        />
        <Textarea
          value={create.tags}
          onChange={(event) => onFieldChange("tags", event.target.value)}
          placeholder="Tags, comma separated (optional)"
          aria-label="Profile tags"
          disabled={create.isCreating}
        />
        <SelectField
          value={create.visibility}
          onChange={(event) =>
            onFieldChange("visibility", event.target.value)
          }
          disabled={create.isCreating}
          aria-label="Create visibility"
        >
          <option value="private">Private</option>
          <option value="workspace">Workspace</option>
        </SelectField>
        <label className="flex items-start gap-2 text-xs">
          <Checkbox
            checked={create.confirmOwnership}
            onCheckedChange={(checked) => onFieldChange("confirmOwnership", checked)}
            disabled={create.isCreating}
          />
          <span>I own or have rights to the training audio I will upload.</span>
        </label>
        <label className="flex items-start gap-2 text-xs">
          <Checkbox
            checked={create.confirmTrainingCost}
            onCheckedChange={(checked) => onFieldChange("confirmTrainingCost", checked)}
            disabled={create.isCreating}
          />
          <span>{MUSIC_FINETUNE_CREATE_CONFIRMATION_MESSAGE}</span>
        </label>
        <Button
          type="button"
          size="sm"
          className="w-fit"
          disabled={
            create.isCreating ||
            create.name.trim().length < 5 ||
            !create.genre.trim()
          }
          onClick={onCreate}
        >
          {create.isCreating && <Loader2 className="animate-spin" />}
          Choose training audio and create
        </Button>
      </div>
    </div>
  );
}
