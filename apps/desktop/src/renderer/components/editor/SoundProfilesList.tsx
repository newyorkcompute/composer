"use client";

import type { MusicFinetune } from "../../../shared/music-finetune-schema";
import { SoundProfileCard } from "./SoundProfileCard";
import type {
  EditFormState,
  SoundProfileStatusLabels,
  SoundProfilesLoadState,
} from "./sound-profiles-ui";

export function SoundProfilesList({
  profiles,
  enabled,
  loadState,
  selectionFinetuneId,
  busyProfileId,
  editingId,
  edit,
  statusLabels,
  onSelect,
  onEdit,
  onDelete,
  onEditFieldChange,
  onSaveEdit,
  onCancelEdit,
}: {
  profiles: MusicFinetune[];
  enabled: boolean;
  loadState: SoundProfilesLoadState;
  selectionFinetuneId: string | undefined;
  busyProfileId: string | null;
  editingId: string | null;
  edit: EditFormState;
  statusLabels: SoundProfileStatusLabels;
  onSelect: (profile: MusicFinetune) => void;
  onEdit: (profile: MusicFinetune) => void;
  onDelete: (profile: MusicFinetune) => void;
  onEditFieldChange: (
    field: Exclude<keyof EditFormState, "id">,
    value: string,
  ) => void;
  onSaveEdit: (profileId: string) => void;
  onCancelEdit: () => void;
}) {
  return (
    <div className="mt-4 space-y-3" aria-live="polite">
      {profiles.length === 0 && loadState === "idle" && (
        <p className="text-xs text-muted-foreground">
          No sound profiles yet. Create one below or refresh after configuring
          your API key.
        </p>
      )}
      {profiles.map((profile) => (
        <SoundProfileCard
          key={profile.id}
          profile={profile}
          enabled={enabled}
          selectionFinetuneId={selectionFinetuneId}
          busyProfileId={busyProfileId}
          editingId={editingId}
          edit={edit}
          statusLabels={statusLabels}
          onSelect={onSelect}
          onEdit={onEdit}
          onDelete={onDelete}
          onEditFieldChange={onEditFieldChange}
          onSaveEdit={onSaveEdit}
          onCancelEdit={onCancelEdit}
        />
      ))}
    </div>
  );
}
