"use client";

import { useEffect, useSyncExternalStore } from "react";

import type { MusicProviderId } from "@composer/ai-music/music-provider";
import {
  getMusicProviderSelectionSnapshot,
  loadMusicProviderSelection,
  selectMusicProvider,
  subscribeMusicProviderSelection,
  type MusicProviderSelectionSnapshot,
} from "./music-provider-selection";

export type UseMusicProviderSelectionResult = MusicProviderSelectionSnapshot & {
  isBusy: boolean;
  selectProvider: (providerId: MusicProviderId) => Promise<void>;
};

export function useMusicProviderSelection(): UseMusicProviderSelectionResult {
  const state = useSyncExternalStore(
    subscribeMusicProviderSelection,
    getMusicProviderSelectionSnapshot,
  );

  useEffect(() => {
    void loadMusicProviderSelection();
  }, []);

  return {
    ...state,
    isBusy: state.isLoading || state.isSelecting,
    selectProvider: selectMusicProvider,
  };
}