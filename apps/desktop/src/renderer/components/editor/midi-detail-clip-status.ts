export function clipReadOnlyStatusSuffix(
  collapsed: boolean,
  isPreviewClip: boolean,
  isLockedClip: boolean,
): string {
  if (collapsed) return "";
  if (isPreviewClip) return " · preview (read-only)";
  if (isLockedClip) return " · locked (read-only)";
  return "";
}