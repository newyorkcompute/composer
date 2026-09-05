"use client";

import { AlertTriangle, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  formatMusicFinetuneFailureReason,
  isMusicFinetuneOwnedByUser,
  isMusicFinetuneSelectable,
  type MusicFinetune,
} from "../../../shared/music-finetune-schema";
import { describeMusicFinetuneCreator } from "../../hooks/useMusicFinetuneProfiles";
import { SoundProfileEditForm } from "./SoundProfileEditForm";
import type {
  EditFormState,
  SoundProfileStatusLabels,
} from "./sound-profiles-ui";

function SoundProfileCardMetadata({
  profile,
  statusLabels,
}: {
  profile: MusicFinetune;
  statusLabels: SoundProfileStatusLabels;
}) {
  const failureReason = formatMusicFinetuneFailureReason(profile.failureReason);
  const progressPercent =
    profile.trainingProgress !== undefined
      ? Math.round(profile.trainingProgress * 100)
      : undefined;
  const showProgress =
    progressPercent !== undefined &&
    (profile.status === "pending" || profile.status === "in_progress");

  return (
    <div>
      <h3 className="text-sm font-medium">{profile.name}</h3>
      <p className="mt-1 text-xs text-muted-foreground">
        {profile.primaryGenre ?? "Unspecified genre"} ·{" "}
        {statusLabels[profile.status]} ·{" "}
        {describeMusicFinetuneCreator(profile.createdBy)} · {profile.visibility}
      </p>
      {profile.tags.length > 0 && (
        <p className="mt-1 text-xs text-muted-foreground">
          Tags: {profile.tags.join(", ")}
        </p>
      )}
      {showProgress && (
        <p className="mt-1 text-xs text-muted-foreground">
          Training progress: {progressPercent}%
        </p>
      )}
      {failureReason && (
        <p className="mt-1 flex items-start gap-1 text-xs text-(--red)">
          <AlertTriangle size={12} className="mt-px shrink-0" />
          <span>{failureReason}</span>
        </p>
      )}
    </div>
  );
}

function SoundProfileCardActions({
  profile,
  enabled,
  selectable,
  owned,
  isSelected,
  busy,
  onSelect,
  onEdit,
  onDelete,
}: {
  profile: MusicFinetune;
  enabled: boolean;
  selectable: boolean;
  owned: boolean;
  isSelected: boolean;
  busy: boolean;
  onSelect: (profile: MusicFinetune) => void;
  onEdit: (profile: MusicFinetune) => void;
  onDelete: (profile: MusicFinetune) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        type="button"
        size="sm"
        variant={isSelected ? "default" : "outline"}
        disabled={!enabled || !selectable || busy}
        onClick={() => onSelect(profile)}
      >
        {isSelected ? "Selected" : "Select"}
      </Button>
      {owned && (
        <>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!enabled || busy}
            onClick={() => onEdit(profile)}
          >
            Edit
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={!enabled || busy}
            onClick={() => onDelete(profile)}
            aria-label={`Delete ${profile.name}`}
          >
            <Trash2 size={14} />
          </Button>
        </>
      )}
    </div>
  );
}

export function SoundProfileCard({
  profile,
  enabled,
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
  profile: MusicFinetune;
  enabled: boolean;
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
  const selectable = isMusicFinetuneSelectable(profile);
  const owned = isMusicFinetuneOwnedByUser(profile);
  const isSelected = selectionFinetuneId === profile.id;
  const busy = busyProfileId === profile.id;
  const isEditing = editingId === profile.id && owned;

  return (
    <article
      className="rounded-md border border-border bg-black/10 p-3"
      aria-label={`Sound profile ${profile.name}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <SoundProfileCardMetadata profile={profile} statusLabels={statusLabels} />
        <SoundProfileCardActions
          profile={profile}
          enabled={enabled}
          selectable={selectable}
          owned={owned}
          isSelected={isSelected}
          busy={busy}
          onSelect={onSelect}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      </div>

      {isEditing && (
        <SoundProfileEditForm
          edit={edit}
          busy={busy}
          onFieldChange={onEditFieldChange}
          onSave={() => onSaveEdit(profile.id)}
          onCancel={onCancelEdit}
        />
      )}
    </article>
  );
}
