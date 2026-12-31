import {
  DEFAULT_MUSIC_PROVIDER_ID,
  MUSIC_PROVIDER_IDS,
  type MusicProviderId,
} from "@composer/ai-music/music-provider";

type StoreListener = () => void;

export type MusicProviderSelectionSnapshot = {
  activeProviderId: MusicProviderId;
  configuredProviderIds: readonly MusicProviderId[];
  /** Those of them that credits pay for, and that only write new songs. */
  newSongsOnlyIds: readonly MusicProviderId[];
  isLoading: boolean;
  isSelecting: boolean;
  error: string | null;
  hasLoaded: boolean;
  settingsAvailable: boolean;
};

const DEFAULT_SNAPSHOT: MusicProviderSelectionSnapshot = {
  activeProviderId: DEFAULT_MUSIC_PROVIDER_ID,
  configuredProviderIds: [],
  newSongsOnlyIds: [],
  isLoading: false,
  isSelecting: false,
  error: null,
  hasLoaded: false,
  settingsAvailable: false,
};

export function isMusicProviderId(value: string): value is MusicProviderId {
  return (MUSIC_PROVIDER_IDS as readonly string[]).includes(value);
}

let snapshot: MusicProviderSelectionSnapshot = { ...DEFAULT_SNAPSHOT };
const listeners = new Set<StoreListener>();
let inflightLoad: Promise<void> | null = null;
let loadGeneration = 0;

function hasSettingsApi(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.composer?.settings?.getMusicProvider === "function" &&
    typeof window.composer?.settings?.setMusicProvider === "function"
  );
}

function publish(next: MusicProviderSelectionSnapshot): void {
  snapshot = next;
  for (const listener of listeners) {
    listener();
  }
}

function patch(partial: Partial<MusicProviderSelectionSnapshot>): void {
  publish({ ...snapshot, ...partial });
}

async function performLoad(generation: number): Promise<void> {
  if (!hasSettingsApi()) {
    if (generation !== loadGeneration) return;
    publish({
      ...DEFAULT_SNAPSHOT,
      hasLoaded: true,
      settingsAvailable: false,
    });
    return;
  }

  // Once it has loaded, the choice stays usable while it is checked again.
  patch({ isLoading: !snapshot.hasLoaded, error: null });

  try {
    const { activeProviderId, configuredProviderIds, newSongsOnlyIds = [] } =
      await window.composer.settings.getMusicProvider();
    if (generation !== loadGeneration) return;
    publish({
      activeProviderId,
      configuredProviderIds,
      newSongsOnlyIds,
      isLoading: false,
      isSelecting: false,
      error: null,
      hasLoaded: true,
      settingsAvailable: true,
    });
  } catch (error) {
    if (generation !== loadGeneration) return;
    publish({
      ...snapshot,
      isLoading: false,
      hasLoaded: true,
      settingsAvailable: true,
      error:
        error instanceof Error
          ? error.message
          : "Could not load music provider settings.",
    });
  }
}

/** Another window can have changed it. A choice being saved here is newer than what this would read. */
function checkAgain(): void {
  if (!snapshot.isSelecting) void refreshMusicProviderSelection();
}

export function subscribeMusicProviderSelection(
  listener: StoreListener,
): () => void {
  if (listeners.size === 0) window.addEventListener("focus", checkAgain);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("focus", checkAgain);
  };
}

export function getMusicProviderSelectionSnapshot(): MusicProviderSelectionSnapshot {
  return snapshot;
}

export function loadMusicProviderSelection(): Promise<void> {
  if (inflightLoad) {
    return inflightLoad;
  }
  const generation = ++loadGeneration;
  inflightLoad = performLoad(generation).finally(() => {
    inflightLoad = null;
  });
  return inflightLoad;
}

export function refreshMusicProviderSelection(): Promise<void> {
  loadGeneration += 1;
  inflightLoad = null;
  const generation = loadGeneration;
  inflightLoad = performLoad(generation).finally(() => {
    inflightLoad = null;
  });
  return inflightLoad;
}

export async function selectMusicProvider(
  providerId: MusicProviderId,
): Promise<void> {
  // Picking the provider that is already active still counts: it makes the default a choice.
  if (snapshot.isSelecting) {
    return;
  }
  if (!hasSettingsApi()) {
    return;
  }

  const shouldReloadFlags = !snapshot.hasLoaded;
  loadGeneration += 1;
  inflightLoad = null;
  patch({ isSelecting: true, error: null });
  try {
    const status =
      await window.composer.settings.setMusicProvider(providerId);
    patch({
      activeProviderId: status.activeProviderId,
      isSelecting: false,
      isLoading: false,
      hasLoaded: true,
      settingsAvailable: true,
      error: null,
    });
    if (shouldReloadFlags) {
      await refreshMusicProviderSelection();
    }
  } catch (error) {
    patch({
      isSelecting: false,
      isLoading: false,
      error:
        error instanceof Error
          ? error.message
          : "Could not change the music provider.",
    });
  }
}

export function resetMusicProviderSelectionForTest(): void {
  loadGeneration += 1;
  inflightLoad = null;
  snapshot = { ...DEFAULT_SNAPSHOT };
  listeners.clear();
  if (typeof window !== "undefined") window.removeEventListener("focus", checkAgain);
}