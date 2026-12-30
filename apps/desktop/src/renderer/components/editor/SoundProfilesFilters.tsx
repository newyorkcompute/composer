"use client";

import { Field, FieldLabel } from "@composer/ui/components/field";
import { SelectField } from "@composer/ui/components/select-field";
import type { MusicFinetuneListFilter } from "../../../shared/music-finetune-schema";

export function SoundProfilesFilters({
  filter,
  onFilterChange,
}: {
  filter: MusicFinetuneListFilter;
  onFilterChange: (next: MusicFinetuneListFilter) => void;
}) {

  return (
    <div className="mt-4 grid gap-3 sm:grid-cols-3">
      <Field>
        <FieldLabel>Creator</FieldLabel>
        <SelectField
          className="w-full"
          value={filter.createdBy ?? ""}
          onChange={(event) =>
            onFilterChange({
              ...filter,
              createdBy:
                event.target.value === ""
                  ? undefined
                  : (event.target.value as typeof filter.createdBy),
            })
          }
          aria-label="Filter by creator"
        >
          <option value="">All creators</option>
          <option value="self">Mine</option>
          <option value="workspace">Workspace</option>
          <option value="elevenlabs">ElevenLabs</option>
        </SelectField>
      </Field>
      <Field>
        <FieldLabel>Visibility</FieldLabel>
        <SelectField
          className="w-full"
          value={filter.visibility ?? ""}
          onChange={(event) =>
            onFilterChange({
              ...filter,
              visibility:
                event.target.value === ""
                  ? undefined
                  : (event.target.value as typeof filter.visibility),
            })
          }
          aria-label="Filter by visibility"
        >
          <option value="">All visibility</option>
          <option value="private">Private</option>
          <option value="workspace">Workspace</option>
          <option value="public">Public</option>
        </SelectField>
      </Field>
      <Field>
        <FieldLabel>Sort</FieldLabel>
        <SelectField
          className="w-full"
          value={`${filter.sort}:${filter.sortDirection}`}
          onChange={(event) => {
            const [sort, sortDirection] = event.target.value.split(":");
            onFilterChange({
              ...filter,
              sort: sort as typeof filter.sort,
              sortDirection: sortDirection as typeof filter.sortDirection,
            });
          }}
          aria-label="Sort sound profiles"
        >
          <option value="created_at:desc">Newest first</option>
          <option value="created_at:asc">Oldest first</option>
          <option value="name:asc">Name A–Z</option>
          <option value="name:desc">Name Z–A</option>
        </SelectField>
      </Field>
    </div>
  );
}
