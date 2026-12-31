const STORAGE_KEY = "composer.previewVolume";
/** Loud enough to hear, but not startling on headphones. */
const FIRST_VOLUME = 0.5;

/** How loud samples were last previewed, from 0 to 1. */
export function getPreviewVolume(): number {
  const stored = localStorage.getItem(STORAGE_KEY);
  const volume = stored ? Number(stored) : NaN;
  return volume >= 0 && volume <= 1 ? volume : FIRST_VOLUME;
}

export function rememberPreviewVolume(volume: number): void {
  localStorage.setItem(STORAGE_KEY, String(volume));
}
