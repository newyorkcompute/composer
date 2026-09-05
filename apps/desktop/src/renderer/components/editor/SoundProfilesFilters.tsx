"use client";

import { SelectField } from "@/components/ui/select-field";
import type { MusicFinetuneListFilter } from "../../../shared/music-finetune-schema";

export function SoundProfilesFilters({
  enabled,
  filter,
  onFilterChange,
}: {
  enabled: boolean;
  filter: MusicFinetuneListFilter;
  onFilterChange: (next: MusicFinetuneListFilter) => void;
}) {
  return (
    <div className="mt-4 grid gap-3 sm:grid-cols-3">
      <label className="text-xs">
        <span className="font-medium">Creator</span>
        <SelectField
          className="mt-1 w-full"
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
          disabled={!enabled}
          aria-label="Filter by creator"
        >
          <option value="">All creators</option>
          <option value="self">Mine</option>
          <option value="workspace">Workspace</option>
          <option value="elevenlabs">ElevenLabs</option>
        </SelectField>
      </label>
      <label className="text-xs">
        <span className="font-medium">Visibility</span>
        <SelectField
          className="mt-1 w-full"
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
          disabled={!enabled}
          aria-label="Filter by visibility"
        >
          <option value="">All visibility</option>
          <option value="private">Private</option>
          <option value="workspace">Workspace</option>
          <option value="public">Public</option>
        </SelectField>
      </label>
      <label className="text-xs">
        <span className="font-medium">Sort</span>
        <SelectField
          className="mt-1 w-full"
          value={`${filter.sort}:${filter.sortDirection}`}
          onChange={(event) => {
            const [sort, sortDirection] = event.target.value.split(":");
            onFilterChange({
              ...filter,
              sort: sort as typeof filter.sort,
              sortDirection: sortDirection as typeof filter.sortDirection,
            });
          }}
          disabled={!enabled}
          aria-label="Sort sound profiles"
        >
          <option value="created_at:desc">Newest first</option>
          <option value="created_at:asc">Oldest first</option>
          <option value="name:asc">Name A–Z</option>
          <option value="name:desc">Name Z–A</option>
        </SelectField>
      </label>
    </div>
  );
}
