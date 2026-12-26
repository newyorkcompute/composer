import {
  DEFAULT_MUSIC_PROVIDER_ID,
  MUSIC_PROVIDER_IDS,
  type MusicProviderId,
} from "@composer/ai-music/music-provider";

type StoreListener = () => void;

export type MusicProviderSelectionSnapshot = {
  activeProviderId: MusicProviderId;
  elevenLabsConfigured: boolean;
  lyriaConfigured: boolean;
  isLoading: boolean;
  isSelecting: boolean;
  error: string | null;
  hasLoaded: boolean;
  settingsAvailable: boolean;
};

const DEFAULT_SNAPSHOT: MusicProviderSelectionSnapshot = {
  activeProviderId: DEFAULT_MUSIC_PROVIDER_ID,
  elevenLabsConfigured: false,
  lyriaConfigured: false,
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
    typeof window.composer?.settings?.setMusicProvider === "function" &&
    typeof window.composer?.settings?.getElevenLabs === "function" &&
    typeof window.composer?.settings?.getGemini === "function"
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

/** A key that can't be read must not hide the other provider. Its Settings section shows why. */
const unreadableKey = () => ({ configured: false });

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

  patch({ isLoading: true, error: null });

  try {
    const settings = window.composer.settings;
    const [providerStatus, elevenLabsStatus, geminiStatus] = await Promise.all([
      settings.getMusicProvider(),
      settings.getElevenLabs().catch(unreadableKey),
      settings.getGemini().catch(unreadableKey),
    ]);
    if (generation !== loadGeneration) return;
    publish({
      activeProviderId: providerStatus.activeProviderId,
      elevenLabsConfigured: elevenLabsStatus.configured,
      lyriaConfigured: geminiStatus.configured,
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

export function subscribeMusicProviderSelection(
  listener: StoreListener,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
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
}