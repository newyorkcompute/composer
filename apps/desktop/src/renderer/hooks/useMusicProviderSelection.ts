"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";

import type { MusicProviderId } from "../../shared/music-provider";
import {
  getMusicProviderSelectionSnapshot,
  loadMusicProviderSelection,
  refreshMusicProviderSelection,
  selectMusicProvider,
  subscribeMusicProviderSelection,
  type MusicProviderSelectionSnapshot,
} from "./music-provider-selection";

export type UseMusicProviderSelectionResult = MusicProviderSelectionSnapshot & {
  isBusy: boolean;
  selectProvider: (providerId: MusicProviderId) => Promise<void>;
  refresh: () => Promise<void>;
};

function getServerSnapshot(): MusicProviderSelectionSnapshot {
  return getMusicProviderSelectionSnapshot();
}

export function useMusicProviderSelection(): UseMusicProviderSelectionResult {
  const state = useSyncExternalStore(
    subscribeMusicProviderSelection,
    getMusicProviderSelectionSnapshot,
    getServerSnapshot,
  );

  useEffect(() => {
    void loadMusicProviderSelection();
  }, []);

  const selectProvider = useCallback(async (providerId: MusicProviderId) => {
    await selectMusicProvider(providerId);
  }, []);

  const refresh = useCallback(async () => {
    await refreshMusicProviderSelection();
  }, []);

  return {
    ...state,
    isBusy: state.isLoading || state.isSelecting,
    selectProvider,
    refresh,
  };
}