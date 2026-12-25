/**
 * The music colors, matching `--track-0` to `--track-6` in `packages/ui/src/theme.css`.
 * Use these only for persisted project data (clip and section colors) that
 * cannot store `var(--token)` values. UI chrome should read CSS semantic tokens.
 */
export const PALETTE = {
  amber: "#f0a63c",
  coral: "#f2796a",
  teal: "#36c5a4",
  violet: "#a68cf5",
  sky: "#62b2f2",
  pink: "#ee82bb",
  lime: "#bdd65a",
  gray: "#a2a2ab",
} as const;
