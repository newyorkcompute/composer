export type ArrangementClipTrackKind = "midi" | "audio";

/** Optional per-clip override; reserved for future user color customization. */
export type ArrangementClipColorOverride = string | null | undefined;

/**
 * Logic-style arrangement defaults: MIDI regions green, audio regions blue.
 * Values mirror `--color-clip-midi` / `--color-clip-audio` in globals.css.
 */
export const ARRANGEMENT_CLIP_BACKGROUND_COLORS = {
  midi: "var(--clip-midi)",
  audio: "var(--clip-audio)",
} as const satisfies Record<ArrangementClipTrackKind, string>;

export function resolveArrangementClipBackgroundColor(
  trackKind: ArrangementClipTrackKind,
  colorOverride?: ArrangementClipColorOverride,
): string {
  if (colorOverride) {
    return colorOverride;
  }

  return ARRANGEMENT_CLIP_BACKGROUND_COLORS[trackKind];
}
