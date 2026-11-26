"use client";

import { useMemo, useReducer, useState } from "react";
import { Loader2 } from "lucide-react";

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
import { SoundProfileCreateForm } from "./SoundProfileCreateForm";
import { SoundProfilesFilters } from "./SoundProfilesFilters";
import { SoundProfilesList } from "./SoundProfilesList";
import { SoundProfilesSectionHeader } from "./SoundProfilesSectionHeader";
import { SoundProfilesSelectionPanel } from "./SoundProfilesSelectionPanel";
import {
  initialUiState,
  randomRequestId,
  tagsFromInput,
  uiReducer,
} from "./sound-profiles-ui";

interface SoundProfilesSectionProps {
  enabled: boolean;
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
    <section
      className="mt-5 rounded-lg border border-border bg-black/15 p-4"
      aria-labelledby="sound-profiles-settings-title"
    >
      <SoundProfilesSectionHeader
        enabled={enabled}
        loadState={loadState}
        onRefresh={() => void refresh()}
      />

      {featureAvailability === "unavailable" && (
        <p className="mt-4 text-xs text-muted-foreground" role="status">
          {featureUnavailableMessage}
        </p>
      )}

      {featureAvailability !== "unavailable" && (
        <SoundProfilesFilters
          enabled={enabled}
          filter={filter}
          onFilterChange={setFilter}
        />
      )}

      {featureAvailability !== "unavailable" && selection && (
        <SoundProfilesSelectionPanel
          enabled={enabled}
          selection={selection}
          selectedProfile={selectedProfile}
          strength={strength}
          strengthSaveState={strengthSaveState}
          onClearSelection={() => void clearSelectedProfile()}
          onStrengthChange={persistStrength}
        />
      )}

      {featureAvailability !== "unavailable" && (
        <SoundProfilesList
          profiles={profiles}
          enabled={enabled}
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
        <SoundProfileCreateForm
          enabled={enabled}
          create={ui.create}
          onFieldChange={(field, value) =>
            dispatch({ type: "set-create-field", field, value })
          }
          onCreate={() => void createProfile()}
        />
      )}

      {(error || ui.feedback) && (
        <p
          className={`mt-3 text-xs ${error ? "text-(--red)" : "text-muted-foreground"}`}
          role="status"
        >
          {error ?? ui.feedback}
        </p>
      )}
      <ConfirmAlertDialog
        controller={confirmDelete.controller}
        agentConfirm="Permanently deletes this sound profile"
      />
    </section>
  );
}
