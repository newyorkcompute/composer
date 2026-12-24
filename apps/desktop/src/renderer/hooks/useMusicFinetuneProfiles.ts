"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  FINETUNE_LIST_POLL_INTERVAL_MS,
  FINETUNE_SELECTION_STRENGTH_DEBOUNCE_MS,
  FINETUNE_STATUS_LABELS,
  MUSIC_FINETUNE_FEATURE_UNAVAILABLE_MESSAGE,
} from "../../shared/music-finetune-constants";
import {
  isFinetuneFeatureUnavailableFailure,
  isFinetuneProfileNotFoundFailure,
  isMusicFinetuneProviderFailureEnvelope,
  isMusicFinetuneTerminalStatus,
  type MusicFinetune,
  type MusicFinetuneListFilter,
  type MusicFinetuneListPage,
  type MusicFinetuneSelection,
  type MusicFinetuneProviderFailureEnvelope,
} from "../../shared/music-finetune-schema";

type LoadState = "idle" | "loading" | "loading-more";
type FeatureAvailability = "unknown" | "available" | "unavailable";

function mergeProfiles(
  current: MusicFinetune[],
  incoming: MusicFinetune[],
  append: boolean,
): MusicFinetune[] {
  if (!append) {
    return incoming;
  }
  const seen = new Set(current.map((profile) => profile.id));
  const merged = [...current];
  for (const profile of incoming) {
    if (seen.has(profile.id)) {
      const index = merged.findIndex((entry) => entry.id === profile.id);
      if (index >= 0) {
        merged[index] = profile;
      }
      continue;
    }
    merged.push(profile);
    seen.add(profile.id);
  }
  return merged;
}

function profilesNeedPolling(profiles: readonly MusicFinetune[]): boolean {
  return profiles.some(
    (profile) =>
      profile.status === "pending" || profile.status === "in_progress",
  );
}

function collectPollingProfileIds(profiles: readonly MusicFinetune[]): string[] {
  const ids: string[] = [];
  for (const profile of profiles) {
    if (profile.status === "pending" || profile.status === "in_progress") {
      ids.push(profile.id);
    }
  }
  return ids;
}

async function pollProfilesSequentially(
  profileIds: readonly string[],
  getProfile: (profileId: string) => Promise<MusicFinetune | MusicFinetuneProviderFailureEnvelope>,
  callbacks: {
    onProfileUpdated: (profileId: string, profile: MusicFinetune) => void;
    onProfileDeleted: (profileId: string) => void;
  },
  shouldContinue: () => boolean,
): Promise<void> {
  let chain: Promise<void> = Promise.resolve();
  for (const profileId of profileIds) {
    chain = chain.then(async () => {
      if (!shouldContinue()) {
        return;
      }
      try {
        const response = await getProfile(profileId);
        if (!shouldContinue()) {
          return;
        }
        if (isMusicFinetuneProviderFailureEnvelope(response)) {
          if (isFinetuneProfileNotFoundFailure(response)) {
            callbacks.onProfileDeleted(profileId);
          }
          return;
        }
        callbacks.onProfileUpdated(profileId, response);
      } catch {
        // Ignore transient poll failures; the next poll will retry.
      }
    });
  }
  await chain;
}

export function useMusicFinetuneProfiles(enabled: boolean) {
  const [profiles, setProfiles] = useState<MusicFinetune[]>([]);
  const [selection, setSelection] = useState<MusicFinetuneSelection | null>(
    null,
  );
  const [strength, setStrength] = useState(1);
  const [filter, setFilterState] = useState<MusicFinetuneListFilter>({
    pageSize: 50,
    sort: "created_at",
    sortDirection: "desc",
  });
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [hasMore, setHasMore] = useState(false);
  const [loadState, setLoadState] = useState<LoadState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [featureAvailability, setFeatureAvailability] =
    useState<FeatureAvailability>("unknown");
  const [strengthSaveState, setStrengthSaveState] = useState<
    "idle" | "saving" | "error"
  >("idle");
  const pollTimerRef = useRef<number | null>(null);
  const pollInFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const activeCreateRequestIdRef = useRef<string | null>(null);
  const strengthDebounceRef = useRef<number | null>(null);
  const selectionRef = useRef<MusicFinetuneSelection | null>(null);
  const selectionMutationVersionRef = useRef(0);

  useEffect(() => {
    selectionRef.current = selection;
  }, [selection]);

  const clearStrengthDebounceTimer = useCallback(() => {
    if (strengthDebounceRef.current !== null) {
      window.clearTimeout(strengthDebounceRef.current);
      strengthDebounceRef.current = null;
    }
  }, []);

  const beginSelectionMutation = useCallback(() => {
    selectionMutationVersionRef.current += 1;
    return selectionMutationVersionRef.current;
  }, []);

  const isCurrentSelectionMutation = useCallback(
    (mutationVersion: number) =>
      mutationVersion === selectionMutationVersionRef.current,
    [],
  );

  const clearPollTimer = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const loadSelection = useCallback(async () => {
    if (!mountedRef.current) return;
    const mutationVersion = selectionMutationVersionRef.current;
    try {
      const current = await window.composer.music.finetunes.getSelection();
      if (!mountedRef.current) return;
      if (mutationVersion !== selectionMutationVersionRef.current) {
        return;
      }

      const pendingStrengthSave = strengthDebounceRef.current !== null;
      const sameFinetune =
        current?.finetuneId !== undefined &&
        current.finetuneId === selectionRef.current?.finetuneId;

      if (sameFinetune && pendingStrengthSave) {
        setSelection(current);
        return;
      }

      clearStrengthDebounceTimer();
      setSelection(current);
      if (current) {
        setStrength(current.strength);
      } else {
        setStrength(1);
      }
    } catch (loadError) {
      if (!mountedRef.current) return;
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Could not load selected sound profile.",
      );
    }
  }, [clearStrengthDebounceTimer]);

  const refresh = useCallback(
    async (append = false, cursor?: string) => {
      if (!enabled || !mountedRef.current) return;
      setLoadState(append ? "loading-more" : "loading");
      setError(null);
      try {
        const response = await window.composer.music.finetunes.list({
          ...filter,
          ...(append && cursor ? { cursor } : {}),
        });
        if (!mountedRef.current) return;
        if (isMusicFinetuneProviderFailureEnvelope(response)) {
          if (isFinetuneFeatureUnavailableFailure(response)) {
            setFeatureAvailability("unavailable");
            setProfiles([]);
            setHasMore(false);
            setNextCursor(undefined);
            return;
          }
          setFeatureAvailability("available");
          setError(response.message);
          return;
        }
        setFeatureAvailability("available");
        setProfiles((current) =>
          mergeProfiles(current, response.finetunes, append),
        );
        setHasMore(response.hasMore);
        setNextCursor(response.nextCursor);
        await loadSelection();
      } catch (refreshError) {
        if (!mountedRef.current) return;
        setError(
          refreshError instanceof Error
            ? refreshError.message
            : "Could not load sound profiles.",
        );
      } finally {
        if (mountedRef.current) {
          setLoadState("idle");
        }
      }
    },
    [enabled, filter, loadSelection],
  );

  const setFilter = useCallback((next: MusicFinetuneListFilter) => {
    setFilterState(next);
    setProfiles([]);
    setHasMore(false);
    setNextCursor(undefined);
  }, []);

  const clearSelectionForDeletedProfile = useCallback(
    async (finetuneId: string) => {
      const mutationVersion = beginSelectionMutation();
      clearStrengthDebounceTimer();
      try {
        const authoritativeSelection =
          await window.composer.music.finetunes.clearSelection({
            expectedFinetuneId: finetuneId,
          });
        if (!mountedRef.current) return;
        if (!isCurrentSelectionMutation(mutationVersion)) {
          return;
        }
        setSelection(authoritativeSelection);
        if (authoritativeSelection) {
          setStrength(authoritativeSelection.strength);
        } else {
          setStrength(1);
        }
        setStrengthSaveState("idle");
      } catch (clearError) {
        if (!mountedRef.current) return;
        if (!isCurrentSelectionMutation(mutationVersion)) {
          return;
        }
        setError(
          clearError instanceof Error
            ? clearError.message
            : "Could not clear sound profile selection.",
        );
      }
    },
    [
      beginSelectionMutation,
      clearStrengthDebounceTimer,
      isCurrentSelectionMutation,
    ],
  );

  const schedulePoll = useCallback(() => {
    clearPollTimer();
    if (!enabled || !profilesNeedPolling(profiles)) {
      return;
    }
    pollTimerRef.current = window.setTimeout(() => {
      void (async () => {
        if (pollInFlightRef.current) {
          schedulePoll();
          return;
        }
        pollInFlightRef.current = true;
        try {
          await pollProfilesSequentially(
            collectPollingProfileIds(profiles),
            (profileId) => window.composer.music.finetunes.get(profileId),
            {
              onProfileUpdated: (profileId, profile) => {
                setProfiles((current) => {
                  const index = current.findIndex(
                    (entry) => entry.id === profileId,
                  );
                  if (index < 0) {
                    return current;
                  }
                  const next = [...current];
                  next[index] = profile;
                  return next;
                });
              },
              onProfileDeleted: (profileId) => {
                setProfiles((current) =>
                  current.filter((entry) => entry.id !== profileId),
                );
                if (selectionRef.current?.finetuneId !== profileId) {
                  return;
                }
                void clearSelectionForDeletedProfile(profileId);
              },
            },
            () => mountedRef.current,
          );
        } finally {
          pollInFlightRef.current = false;
          if (mountedRef.current) {
            schedulePoll();
          }
        }
      })();
    }, FINETUNE_LIST_POLL_INTERVAL_MS);
  }, [clearPollTimer, clearSelectionForDeletedProfile, enabled, profiles]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearPollTimer();
      clearStrengthDebounceTimer();
      const activeRequestId = activeCreateRequestIdRef.current;
      if (activeRequestId) {
        void window.composer.music.finetunes.cancel(activeRequestId);
      }
    };
  }, [clearPollTimer, clearStrengthDebounceTimer]);

  useEffect(() => {
    if (!enabled) {
      clearPollTimer();
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetches the profiles, and shows that they are loading
    void refresh(false);
    void loadSelection();
  }, [enabled, filter, refresh, loadSelection, clearPollTimer]);

  useEffect(() => {
    schedulePoll();
    return clearPollTimer;
  }, [schedulePoll, clearPollTimer]);

  const loadMore = useCallback(async () => {
    if (!hasMore || !nextCursor || loadState !== "idle") {
      return;
    }
    await refresh(true, nextCursor);
  }, [hasMore, nextCursor, loadState, refresh]);

  const selectProfile = useCallback(
    async (finetuneId: string, nextStrength: number) => {
      const mutationVersion = beginSelectionMutation();
      clearStrengthDebounceTimer();
      setError(null);
      setStrengthSaveState("saving");
      try {
        const response = await window.composer.music.finetunes.setSelection({
          finetuneId,
          strength: nextStrength,
        });
        if (!mountedRef.current) return false;
        if (!isCurrentSelectionMutation(mutationVersion)) {
          return false;
        }
        if (isMusicFinetuneProviderFailureEnvelope(response)) {
          setStrengthSaveState("error");
          setError(response.message);
          return false;
        }
        setSelection(response);
        setStrength(response.strength);
        setStrengthSaveState("idle");
        return true;
      } catch (selectError) {
        if (!mountedRef.current) return false;
        if (!isCurrentSelectionMutation(mutationVersion)) {
          return false;
        }
        setStrengthSaveState("error");
        setError(
          selectError instanceof Error
            ? selectError.message
            : "Could not save sound profile selection.",
        );
        return false;
      } finally {
        if (
          mountedRef.current &&
          isCurrentSelectionMutation(mutationVersion)
        ) {
          setStrengthSaveState((state) =>
            state === "saving" ? "error" : state,
          );
        }
      }
    },
    [beginSelectionMutation, clearStrengthDebounceTimer, isCurrentSelectionMutation],
  );

  const persistStrength = useCallback(
    (nextStrength: number) => {
      setStrength(nextStrength);
      if (!selection) {
        return;
      }
      clearStrengthDebounceTimer();
      const targetFinetuneId = selection.finetuneId;
      strengthDebounceRef.current = window.setTimeout(() => {
        void (async () => {
          if (selectionRef.current?.finetuneId !== targetFinetuneId) {
            return;
          }
          const mutationVersion = beginSelectionMutation();
          setStrengthSaveState("saving");
          try {
            const response = await window.composer.music.finetunes.setSelection({
              finetuneId: targetFinetuneId,
              strength: nextStrength,
            });
            if (!mountedRef.current) return;
            if (!isCurrentSelectionMutation(mutationVersion)) {
              return;
            }
            if (selectionRef.current?.finetuneId !== targetFinetuneId) {
              return;
            }
            if (isMusicFinetuneProviderFailureEnvelope(response)) {
              setStrengthSaveState("error");
              setError(response.message);
              return;
            }
            setSelection(response);
            setStrength(response.strength);
            setStrengthSaveState("idle");
          } catch (persistError) {
            if (!mountedRef.current) return;
            if (!isCurrentSelectionMutation(mutationVersion)) {
              return;
            }
            if (selectionRef.current?.finetuneId !== targetFinetuneId) {
              return;
            }
            setStrengthSaveState("error");
            setError(
              persistError instanceof Error
                ? persistError.message
                : "Could not save sound profile strength.",
            );
          } finally {
            if (
              mountedRef.current &&
              isCurrentSelectionMutation(mutationVersion) &&
              selectionRef.current?.finetuneId === targetFinetuneId
            ) {
              setStrengthSaveState((state) =>
                state === "saving" ? "error" : state,
              );
            }
          }
        })();
      }, FINETUNE_SELECTION_STRENGTH_DEBOUNCE_MS);
    },
    [
      beginSelectionMutation,
      clearStrengthDebounceTimer,
      isCurrentSelectionMutation,
      selection,
    ],
  );

  const clearSelectedProfile = useCallback(async () => {
    const mutationVersion = beginSelectionMutation();
    clearStrengthDebounceTimer();
    setError(null);
    try {
      await window.composer.music.finetunes.clearSelection();
      if (!mountedRef.current) return;
      if (!isCurrentSelectionMutation(mutationVersion)) {
        return;
      }
      setSelection(null);
      setStrength(1);
      setStrengthSaveState("idle");
    } catch (clearError) {
      if (!mountedRef.current) return;
      if (!isCurrentSelectionMutation(mutationVersion)) {
        return;
      }
      setError(
        clearError instanceof Error
          ? clearError.message
          : "Could not clear sound profile selection.",
      );
    }
  }, [
    beginSelectionMutation,
    clearStrengthDebounceTimer,
    isCurrentSelectionMutation,
  ]);

  const registerCreateRequest = useCallback((requestId: string) => {
    activeCreateRequestIdRef.current = requestId;
  }, []);

  const clearCreateRequest = useCallback(() => {
    activeCreateRequestIdRef.current = null;
  }, []);

  const cancelActiveCreate = useCallback(async () => {
    const requestId = activeCreateRequestIdRef.current;
    if (!requestId) return;
    await window.composer.music.finetunes.cancel(requestId);
  }, []);

  return {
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
    featureUnavailableMessage: MUSIC_FINETUNE_FEATURE_UNAVAILABLE_MESSAGE,
    strengthSaveState,
    refresh: () => refresh(false),
    loadMore,
    selectProfile,
    persistStrength,
    clearSelectedProfile,
    loadSelection,
    registerCreateRequest,
    clearCreateRequest,
    cancelActiveCreate,
    statusLabels: FINETUNE_STATUS_LABELS,
  };
}

export function describeMusicFinetuneCreator(
  createdBy: MusicFinetune["createdBy"],
): string {
  switch (createdBy) {
    case "self":
      return "You";
    case "workspace":
      return "Workspace";
    case "elevenlabs":
      return "ElevenLabs";
    default:
      return createdBy;
  }
}

export function isProfilePollingCandidate(profile: MusicFinetune): boolean {
  return !isMusicFinetuneTerminalStatus(profile.status);
}

export type { MusicFinetuneListPage };
