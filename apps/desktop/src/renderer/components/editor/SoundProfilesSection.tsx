"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Loader2,
  Music2,
  RefreshCw,
  Trash2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select-field";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import {
  DEFAULT_FINETUNE_STRENGTH,
  MAX_FINETUNE_STRENGTH,
  MIN_FINETUNE_STRENGTH,
  MUSIC_FINETUNE_CREATE_CONFIRMATION_MESSAGE,
  MUSIC_FINETUNE_TRAINING_DURATION_NOTE,
  MUSIC_FINETUNE_TYPICAL_TRAINING_NOTE,
} from "../../../shared/music-finetune-constants";
import {
  formatMusicFinetuneFailureReason,
  isMusicFinetuneCreateCancelledEnvelope,
  isMusicFinetuneCreateConfirmationRequiredEnvelope,
  isMusicFinetuneOwnedByUser,
  isMusicFinetuneProviderFailureEnvelope,
  isMusicFinetuneSelectable,
  type MusicFinetune,
} from "../../../shared/music-finetune-schema";
import {
  describeMusicFinetuneCreator,
  useMusicFinetuneProfiles,
} from "../../hooks/useMusicFinetuneProfiles";

interface SoundProfilesSectionProps {
  enabled: boolean;
}

function randomRequestId(): string {
  return crypto.randomUUID();
}

function tagsFromInput(value: string): string[] {
  return value
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
}

export function SoundProfilesSection({ enabled }: SoundProfilesSectionProps) {
  const {
    profiles,
    selection,
    strength,
    filter,
    setFilter,
    hasMore,
    loadState,
    error,
    setError,
    featureAvailability,
    featureUnavailableMessage,
    strengthSaveState,
    refresh,
    loadMore,
    selectProfile,
    persistStrength,
    clearSelectedProfile,
    registerCreateRequest,
    clearCreateRequest,
    statusLabels,
  } = useMusicFinetuneProfiles(enabled);

  const [createName, setCreateName] = useState("");
  const [createGenre, setCreateGenre] = useState("");
  const [createTags, setCreateTags] = useState("");
  const [createVisibility, setCreateVisibility] = useState<"private" | "workspace">(
    "private",
  );
  const [confirmOwnership, setConfirmOwnership] = useState(false);
  const [confirmTrainingCost, setConfirmTrainingCost] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editGenre, setEditGenre] = useState("");
  const [editTags, setEditTags] = useState("");
  const [editVisibility, setEditVisibility] = useState<"private" | "workspace">(
    "private",
  );
  const [busyProfileId, setBusyProfileId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const selectedProfile = useMemo(
    () => profiles.find((profile) => profile.id === selection?.finetuneId),
    [profiles, selection?.finetuneId],
  );

  const beginEdit = (profile: MusicFinetune) => {
    setEditingId(profile.id);
    setEditName(profile.name);
    setEditGenre(profile.primaryGenre ?? "");
    setEditTags(profile.tags.join(", "));
    setEditVisibility(
      profile.visibility === "workspace" ? "workspace" : "private",
    );
  };

  const createProfile = async () => {
    if (isCreating) return;
    setIsCreating(true);
    setFeedback(null);
    setError(null);
    const requestId = randomRequestId();
    registerCreateRequest(requestId);
    try {
      const response = await window.composer.music.finetunes.create({
        requestId,
        name: createName.trim(),
        primaryGenre: createGenre.trim(),
        tags: tagsFromInput(createTags),
        visibility: createVisibility,
        confirmOwnership,
        confirmTrainingCost,
      });
      if (isMusicFinetuneCreateConfirmationRequiredEnvelope(response)) {
        setFeedback(response.message);
        return;
      }
      if (isMusicFinetuneCreateCancelledEnvelope(response)) {
        setFeedback(response.message);
        return;
      }
      if (isMusicFinetuneProviderFailureEnvelope(response)) {
        setError(response.message);
        return;
      }
      setFeedback(`Created "${response.name}". Training has started.`);
      setCreateName("");
      setCreateGenre("");
      setCreateTags("");
      setConfirmOwnership(false);
      setConfirmTrainingCost(false);
      await refresh();
    } catch (createError) {
      setError(
        createError instanceof Error
          ? createError.message
          : "Could not create sound profile.",
      );
    } finally {
      clearCreateRequest();
      setIsCreating(false);
    }
  };

  const saveEdit = async (profileId: string) => {
    setBusyProfileId(profileId);
    setError(null);
    try {
      const response = await window.composer.music.finetunes.update({
        id: profileId,
        name: editName.trim(),
        ...(editGenre.trim() ? { primaryGenre: editGenre.trim() } : {}),
        tags: tagsFromInput(editTags),
        visibility: editVisibility,
      });
      if (isMusicFinetuneProviderFailureEnvelope(response)) {
        setError(response.message);
        return;
      }
      setEditingId(null);
      await refresh();
    } catch (updateError) {
      setError(
        updateError instanceof Error
          ? updateError.message
          : "Could not update sound profile.",
      );
    } finally {
      setBusyProfileId(null);
    }
  };

  const deleteProfile = async (profile: MusicFinetune) => {
    const confirmed = window.confirm(
      `Delete "${profile.name}"? This cannot be undone.`,
    );
    if (!confirmed) return;
    setBusyProfileId(profile.id);
    setError(null);
    try {
      const response = await window.composer.music.finetunes.delete(profile.id);
      if (isMusicFinetuneProviderFailureEnvelope(response)) {
        setError(response.message);
        return;
      }
      if (selection?.finetuneId === profile.id) {
        await clearSelectedProfile();
      }
      await refresh();
    } catch (deleteError) {
      setError(
        deleteError instanceof Error
          ? deleteError.message
          : "Could not delete sound profile.",
      );
    } finally {
      setBusyProfileId(null);
    }
  };

  const applySelection = async (profile: MusicFinetune) => {
    if (!isMusicFinetuneSelectable(profile)) {
      return;
    }
    const ok = await selectProfile(profile.id, strength);
    if (ok) {
      setFeedback(`Selected "${profile.name}" for generation.`);
    }
  };

  return (
    <section
      className="mt-5 rounded-lg border border-border bg-black/15 p-4"
      aria-labelledby="sound-profiles-settings-title"
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 rounded-md border border-border bg-(--surface-control) p-2 text-muted-foreground">
          <Music2 size={16} aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="sound-profiles-settings-title"
              className="text-sm font-medium"
            >
              Sound Profiles
            </h2>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void refresh()}
              disabled={!enabled || loadState !== "idle"}
              aria-label="Refresh sound profiles"
            >
              {loadState === "loading" ? (
                <Loader2 className="animate-spin" />
              ) : (
                <RefreshCw size={14} />
              )}
              Refresh
            </Button>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Train or choose ElevenLabs sound profiles to bias music generation.
            Selection applies automatically to prompt, plan, detailed stream,
            inpaint, and reference conditioning requests.
          </p>
        </div>
      </div>

      {featureAvailability === "unavailable" && (
        <p className="mt-4 text-xs text-muted-foreground" role="status">
          {featureUnavailableMessage}
        </p>
      )}

      {featureAvailability !== "unavailable" && (
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <label className="text-xs">
          <span className="font-medium">Creator</span>
          <SelectField
            className="mt-1 w-full"
            value={filter.createdBy ?? ""}
            onChange={(event) =>
              setFilter({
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
              setFilter({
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
              setFilter({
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
      )}

      {featureAvailability !== "unavailable" && selection && (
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
              onClick={() => void clearSelectedProfile()}
              disabled={!enabled}
            >
              Clear selection
            </Button>
          </div>
          <label className="mt-3 block text-xs font-medium" htmlFor="finetune-strength">
            Profile strength
          </label>
          <Slider
            id="finetune-strength"
            className="mt-2"
            min={MIN_FINETUNE_STRENGTH}
            max={MAX_FINETUNE_STRENGTH}
            step={0.05}
            value={[strength]}
            onValueChange={(values) =>
              persistStrength(values[0] ?? DEFAULT_FINETUNE_STRENGTH)
            }
            aria-label="Sound profile strength"
            aria-valuetext={`${strength.toFixed(2)}`}
            disabled={!enabled || strengthSaveState === "saving"}
          />
          {strengthSaveState === "saving" && (
            <p className="mt-2 text-xs text-muted-foreground" role="status">
              Saving strength…
            </p>
          )}
          {strengthSaveState === "error" && (
            <p className="mt-2 text-xs text-(--red)" role="status">
              Could not save strength. Try again.
            </p>
          )}
        </div>
      )}

      {featureAvailability !== "unavailable" && (
      <div className="mt-4 space-y-3" aria-live="polite">
        {profiles.length === 0 && loadState === "idle" && (
          <p className="text-xs text-muted-foreground">
            No sound profiles yet. Create one below or refresh after configuring
            your API key.
          </p>
        )}
        {profiles.map((profile) => {
          const selectable = isMusicFinetuneSelectable(profile);
          const owned = isMusicFinetuneOwnedByUser(profile);
          const failureReason = formatMusicFinetuneFailureReason(
            profile.failureReason,
          );
          const progressPercent =
            profile.trainingProgress !== undefined
              ? Math.round(profile.trainingProgress * 100)
              : undefined;
          return (
            <article
              key={profile.id}
              className="rounded-md border border-border bg-black/10 p-3"
              aria-label={`Sound profile ${profile.name}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-medium">{profile.name}</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {profile.primaryGenre ?? "Unspecified genre"} · {statusLabels[profile.status]} ·{" "}
                    {describeMusicFinetuneCreator(profile.createdBy)} ·{" "}
                    {profile.visibility}
                  </p>
                  {profile.tags.length > 0 && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Tags: {profile.tags.join(", ")}
                    </p>
                  )}
                  {progressPercent !== undefined &&
                    (profile.status === "pending" ||
                      profile.status === "in_progress") && (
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
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={selection?.finetuneId === profile.id ? "default" : "outline"}
                    disabled={!enabled || !selectable || busyProfileId === profile.id}
                    onClick={() => void applySelection(profile)}
                  >
                    {selection?.finetuneId === profile.id ? "Selected" : "Select"}
                  </Button>
                  {owned && (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={!enabled || busyProfileId === profile.id}
                        onClick={() => beginEdit(profile)}
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={!enabled || busyProfileId === profile.id}
                        onClick={() => void deleteProfile(profile)}
                        aria-label={`Delete ${profile.name}`}
                      >
                        <Trash2 size={14} />
                      </Button>
                    </>
                  )}
                </div>
              </div>

              {editingId === profile.id && owned && (
                <div className="mt-3 grid gap-2 border-t border-border pt-3">
                  <Input
                    value={editName}
                    onChange={(event) => setEditName(event.target.value)}
                    aria-label="Profile name"
                  />
                  <Input
                    value={editGenre}
                    onChange={(event) => setEditGenre(event.target.value)}
                    placeholder="Primary genre"
                    aria-label="Primary genre"
                  />
                  <Input
                    value={editTags}
                    onChange={(event) => setEditTags(event.target.value)}
                    placeholder="Tags, comma separated"
                    aria-label="Profile tags"
                  />
                  <SelectField
                    value={editVisibility}
                    onChange={(event) =>
                      setEditVisibility(event.target.value as "private" | "workspace")
                    }
                    aria-label="Profile visibility"
                  >
                    <option value="private">Private</option>
                    <option value="workspace">Workspace</option>
                  </SelectField>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void saveEdit(profile.id)}
                      disabled={busyProfileId === profile.id}
                    >
                      Save changes
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setEditingId(null)}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
      )}

      {featureAvailability !== "unavailable" && hasMore && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-3"
          disabled={!enabled || loadState !== "idle"}
          onClick={() => void loadMore()}
        >
          {loadState === "loading-more" && <Loader2 className="animate-spin" />}
          Load more
        </Button>
      )}

      {featureAvailability !== "unavailable" && (
      <div className="mt-5 border-t border-border pt-4">
        <h3 className="text-sm font-medium">Create sound profile</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          {MUSIC_FINETUNE_TRAINING_DURATION_NOTE} {MUSIC_FINETUNE_TYPICAL_TRAINING_NOTE}
        </p>
        <div className="mt-3 grid gap-2">
          <Input
            value={createName}
            onChange={(event) => setCreateName(event.target.value)}
            placeholder="Profile name (5–200 characters)"
            aria-label="New profile name"
            disabled={!enabled || isCreating}
          />
          <Input
            value={createGenre}
            onChange={(event) => setCreateGenre(event.target.value)}
            placeholder="Primary genre"
            aria-label="Primary genre"
            disabled={!enabled || isCreating}
          />
          <Textarea
            value={createTags}
            onChange={(event) => setCreateTags(event.target.value)}
            placeholder="Tags, comma separated (optional)"
            aria-label="Profile tags"
            disabled={!enabled || isCreating}
          />
          <SelectField
            value={createVisibility}
            onChange={(event) =>
              setCreateVisibility(event.target.value as "private" | "workspace")
            }
            disabled={!enabled || isCreating}
            aria-label="Create visibility"
          >
            <option value="private">Private</option>
            <option value="workspace">Workspace</option>
          </SelectField>
          <label className="flex items-start gap-2 text-xs">
            <input
              type="checkbox"
              checked={confirmOwnership}
              onChange={(event) => setConfirmOwnership(event.target.checked)}
              disabled={!enabled || isCreating}
            />
            <span>I own or have rights to the training audio I will upload.</span>
          </label>
          <label className="flex items-start gap-2 text-xs">
            <input
              type="checkbox"
              checked={confirmTrainingCost}
              onChange={(event) => setConfirmTrainingCost(event.target.checked)}
              disabled={!enabled || isCreating}
            />
            <span>{MUSIC_FINETUNE_CREATE_CONFIRMATION_MESSAGE}</span>
          </label>
          <Button
            type="button"
            size="sm"
            className="w-fit"
            disabled={
              !enabled ||
              isCreating ||
              createName.trim().length < 5 ||
              !createGenre.trim()
            }
            onClick={() => void createProfile()}
          >
            {isCreating && <Loader2 className="animate-spin" />}
            Choose training audio and create
          </Button>
        </div>
      </div>
      )}

      {(error || feedback) && (
        <p
          className={`mt-3 text-xs ${error ? "text-(--red)" : "text-muted-foreground"}`}
          role="status"
        >
          {error ?? feedback}
        </p>
      )}
    </section>
  );
}
