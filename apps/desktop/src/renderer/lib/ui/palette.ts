/**
 * Hex primitives matching the `:root` ramps in `globals.css`.
 * Use these only for persisted project data (section swatches) that cannot
 * store `var(--token)` values. UI chrome should read CSS semantic tokens.
 */
export const PALETTE = {
  blue400: "#73a3d5",
  blue500: "#3971aa",
  green500: "#66c800",
  yellow500: "#e9ce39",
  red500: "#fc401f",
  pink500: "#fea8cd",
  tan500: "#b8a581",
  neutral400: "#ababab",
  neutral600: "#404040",
} as const;
