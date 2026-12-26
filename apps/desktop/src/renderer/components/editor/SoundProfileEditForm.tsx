"use client";

import { Button } from "@composer/ui/components/button";
import { Input } from "@composer/ui/components/input";
import { SelectField } from "@composer/ui/components/select-field";
import type { EditFormState } from "./sound-profiles-ui";

export function SoundProfileEditForm({
  edit,
  busy,
  onFieldChange,
  onSave,
  onCancel,
}: {
  edit: EditFormState;
  busy: boolean;
  onFieldChange: (
    field: Exclude<keyof EditFormState, "id">,
    value: string,
  ) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="mt-3 grid gap-2 border-t border-border pt-3">
      <Input
        value={edit.name}
        onChange={(event) => onFieldChange("name", event.target.value)}
        aria-label="Profile name"
      />
      <Input
        value={edit.genre}
        onChange={(event) => onFieldChange("genre", event.target.value)}
        placeholder="Primary genre"
        aria-label="Primary genre"
      />
      <Input
        value={edit.tags}
        onChange={(event) => onFieldChange("tags", event.target.value)}
        placeholder="Tags, comma separated"
        aria-label="Profile tags"
      />
      <SelectField
        value={edit.visibility}
        onChange={(event) =>
          onFieldChange("visibility", event.target.value)
        }
        aria-label="Profile visibility"
      >
        <option value="private">Private</option>
        <option value="workspace">Workspace</option>
      </SelectField>
      <div className="flex gap-2">
        <Button type="button" size="sm" onClick={onSave} disabled={busy}>
          Save changes
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
