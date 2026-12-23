export type ArrangementClipTrackKind = "midi" | "audio";

/** Optional per-clip override stored on the clip model. */
export type ArrangementClipColorOverride = string | null | undefined;

/**
 * Defaults for a clip without its own color or a track color: MIDI teal, audio sky.
 * Values mirror `--color-clip-midi` / `--color-clip-audio` in globals.css.
 */
export const ARRANGEMENT_CLIP_BACKGROUND_COLORS = {
  midi: "var(--clip-midi)",
  audio: "var(--clip-audio)",
} as const satisfies Record<ArrangementClipTrackKind, string>;

export function resolveArrangementClipBackgroundColor(
  trackKind: ArrangementClipTrackKind,
  colorOverride?: ArrangementClipColorOverride,
  /** Stable per-track accent so clips keep their color across track reorders. */
  trackAccent?: string | null,
): string {
  if (colorOverride) {
    return colorOverride;
  }

  if (trackAccent) {
    return trackAccent;
  }

  return ARRANGEMENT_CLIP_BACKGROUND_COLORS[trackKind];
}
