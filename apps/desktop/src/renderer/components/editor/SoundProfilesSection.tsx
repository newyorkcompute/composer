"use client";

import { useMemo, useReducer, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";

import {
  ConfirmAlertDialog,
  createConfirm,
  type ConfirmAlertDialogPayload,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  isMusicFinetuneCreateCancelledEnvelope,
  isMusicFinetuneCreateConfirmationRequiredEnvelope,
  isMusicFinetuneProviderFailureEnvelope,
  isMusicFinetuneSelectable,
  type MusicFinetune,
} from "../../../shared/music-finetune-schema";
import { useMusicFinetuneProfiles } from "../../hooks/useMusicFinetuneProfiles";
import { SettingsRow } from "./SettingsParts";
import { SoundProfileCreateForm } from "./SoundProfileCreateForm";
import { SoundProfilesFilters } from "./SoundProfilesFilters";
import { SoundProfilesList } from "./SoundProfilesList";
import { SoundProfilesSelectionPanel } from "./SoundProfilesSelectionPanel";
import {
  initialUiState,
  randomRequestId,
  tagsFromInput,
  uiReducer,
} from "./sound-profiles-ui";

interface SoundProfilesSectionProps {
  /** Whether there is an ElevenLabs key. */
  enabled: boolean;
  onAddKey: () => void;
}

export function SoundProfilesSection({ enabled, onAddKey }: SoundProfilesSectionProps) {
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

  const [ui, dispatch] = useReducer(uiReducer, initialUiState);
  const [confirmDelete] = useState(() =>
    createConfirm<ConfirmAlertDialogPayload>(),
  );

  const selectedProfile = useMemo(
    () => profiles.find((profile) => profile.id === selection?.finetuneId),
    [profiles, selection?.finetuneId],
  );

  const createProfile = async () => {
    if (ui.create.isCreating) return;
    dispatch({ type: "set-creating", value: true });
    dispatch({ type: "set-feedback", message: null });
    setError(null);
    const requestId = randomRequestId();
    registerCreateRequest(requestId);
    try {
      const response = await window.composer.music.finetunes.create({
        requestId,
        name: ui.create.name.trim(),
        primaryGenre: ui.create.genre.trim(),
        tags: tagsFromInput(ui.create.tags),
        visibility: ui.create.visibility,
        confirmOwnership: ui.create.confirmOwnership,
        confirmTrainingCost: ui.create.confirmTrainingCost,
      });
      if (isMusicFinetuneCreateConfirmationRequiredEnvelope(response)) {
        dispatch({ type: "set-feedback", message: response.message });
        return;
      }
      if (isMusicFinetuneCreateCancelledEnvelope(response)) {
        dispatch({ type: "set-feedback", message: response.message });
        return;
      }
      if (isMusicFinetuneProviderFailureEnvelope(response)) {
        setError(response.message);
        return;
      }
      dispatch({
        type: "set-feedback",
        message: `Created "${response.name}". Training has started.`,
      });
      dispatch({ type: "reset-create-form" });
      await refresh();
    } catch (createError) {
      setError(
        createError instanceof Error
          ? createError.message
          : "Could not create sound profile.",
      );
    } finally {
      clearCreateRequest();
      dispatch({ type: "set-creating", value: false });
    }
  };

  const saveEdit = async (profileId: string) => {
    dispatch({ type: "set-busy-profile", profileId });
    setError(null);
    try {
      const response = await window.composer.music.finetunes.update({
        id: profileId,
        name: ui.edit.name.trim(),
        ...(ui.edit.genre.trim() ? { primaryGenre: ui.edit.genre.trim() } : {}),
        tags: tagsFromInput(ui.edit.tags),
        visibility: ui.edit.visibility,
      });
      if (isMusicFinetuneProviderFailureEnvelope(response)) {
        setError(response.message);
        return;
      }
      dispatch({ type: "cancel-edit" });
      await refresh();
    } catch (updateError) {
      setError(
        updateError instanceof Error
          ? updateError.message
          : "Could not update sound profile.",
      );
    } finally {
      dispatch({ type: "set-busy-profile", profileId: null });
    }
  };

  const deleteProfile = async (profile: MusicFinetune) => {
    const confirmed = await confirmDelete({
      title: `Delete "${profile.name}"?`,
      description: "This cannot be undone.",
      confirmLabel: "Delete profile",
      destructive: true,
    });
    if (!confirmed) return;
    dispatch({ type: "set-busy-profile", profileId: profile.id });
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
      dispatch({ type: "set-busy-profile", profileId: null });
    }
  };

  const applySelection = async (profile: MusicFinetune) => {
    if (!isMusicFinetuneSelectable(profile)) {
      return;
    }
    const ok = await selectProfile(profile.id, strength);
    if (ok) {
      dispatch({
        type: "set-feedback",
        message: `Selected "${profile.name}" for generation.`,
      });
    }
  };

  return (
    <SettingsRow
      titleId="sound-profiles-settings-title"
      title="Sound profiles"
      description="Choose or train an ElevenLabs profile that shapes the sound of generated music."
      control={
        enabled ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refresh()}
            disabled={loadState !== "idle"}
            aria-label="Refresh sound profiles"
          >
            {loadState === "loading" ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            Refresh
          </Button>
        ) : (
          <Button type="button" variant="outline" size="sm" onClick={onAddKey}>
            Add ElevenLabs key
          </Button>
        )
      }
    >
      {enabled && featureAvailability === "unavailable" && (
        <p className="mt-4 text-xs text-muted-foreground" role="status">
          {featureUnavailableMessage}
        </p>
      )}

      {enabled && featureAvailability !== "unavailable" && (
        <>
          <SoundProfilesFilters filter={filter} onFilterChange={setFilter} />
          {selection && (
            <SoundProfilesSelectionPanel
              selection={selection}
              selectedProfile={selectedProfile}
              strength={strength}
              strengthSaveState={strengthSaveState}
              onClearSelection={() => void clearSelectedProfile()}
              onStrengthChange={persistStrength}
            />
          )}
          <SoundProfilesList
            profiles={profiles}
            loadState={loadState}
            selectionFinetuneId={selection?.finetuneId}
            busyProfileId={ui.busyProfileId}
            editingId={ui.edit.id}
            edit={ui.edit}
            statusLabels={statusLabels}
            onSelect={(profile) => void applySelection(profile)}
            onEdit={(profile) => dispatch({ type: "begin-edit", profile })}
            onDelete={(profile) => void deleteProfile(profile)}
            onEditFieldChange={(field, value) =>
              dispatch({ type: "set-edit-field", field, value })
            }
            onSaveEdit={(profileId) => void saveEdit(profileId)}
            onCancelEdit={() => dispatch({ type: "cancel-edit" })}
          />
          {hasMore && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3"
              disabled={loadState !== "idle"}
              onClick={() => void loadMore()}
            >
              {loadState === "loading-more" && <Loader2 className="animate-spin" />}
              Load more
            </Button>
          )}
          <SoundProfileCreateForm
            create={ui.create}
            onFieldChange={(field, value) =>
              dispatch({ type: "set-create-field", field, value })
            }
            onCreate={() => void createProfile()}
          />
        </>
      )}

      {(error || ui.feedback) && (
        <p
          className={`mt-3 text-xs ${error ? "text-danger" : "text-muted-foreground"}`}
          role="status"
        >
          {error ?? ui.feedback}
        </p>
      )}
      <ConfirmAlertDialog
        controller={confirmDelete.controller}
        agentConfirm="Permanently deletes this sound profile"
      />
    </SettingsRow>
  );
}
