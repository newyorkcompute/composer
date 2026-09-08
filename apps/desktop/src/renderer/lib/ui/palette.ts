/**
 * Hex primitives matching the `:root` ramps in `globals.css`.
 * Use these only for persisted project data (section swatches) that cannot
 * store `var(--token)` values. UI chrome should read CSS semantic tokens.
 */
export const PALETTE = {
  blue400: "#6096f6",
  blue500: "#4f8dff",
  green500: "#66c800",
  yellow500: "#ffd12f",
  red500: "#fc401f",
  pink500: "#fea8cd",
  tan500: "#b8a581",
  neutral400: "#767a82",
  neutral600: "#2f333a",
} as const;
