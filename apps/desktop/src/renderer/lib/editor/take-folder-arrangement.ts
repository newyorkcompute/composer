import {
  findTakeFolderForClip,
  type TakeFolder,
  type TrackTakeFolders,
} from "@composer/desktop/shared/take-folders";

export const TAKE_LANE_HEIGHT_RATIO = 0.72;

export type TrackArrangementHeightInput = {
  takeFolders: TrackTakeFolders;
};

export type TrackClipsArrangementInput<TClip extends { id: string }> = {
  clips: readonly TClip[];
  takeFolders: TrackTakeFolders;
};

export function takeLaneHeight(baseHeight: number): number {
  return Math.max(28, Math.round(baseHeight * TAKE_LANE_HEIGHT_RATIO));
}

/** Expanded rows replace the base height with stacked take lanes (Logic-style). */
export function trackRowHeightWithTakeFolders(
  baseHeight: number,
  folders: TrackTakeFolders,
): number {
  const expanded = folders.find((folder) => folder.expanded);
  if (!expanded) return baseHeight;
  return expanded.takeClipIds.length * takeLaneHeight(baseHeight);
}

export function resolveTrackArrangementRowHeight(
  track: TrackArrangementHeightInput,
  baseHeight: number,
): number {
  return trackRowHeightWithTakeFolders(baseHeight, track.takeFolders);
}

/** Collapsed folders show only the active take; expanded folders show every take lane. */
export function clipsVisibleInArrangement<TClip extends { id: string }>(
  track: TrackClipsArrangementInput<TClip>,
): TClip[] {
  return track.clips.filter((clip) => {
    const folder = findTakeFolderForClip(track.takeFolders, clip.id);
    if (!folder) return true;
    if (folder.expanded) return true;
    return clip.id === folder.activeTakeClipId;
  });
}

export function takeFolderLaneIndex(folder: TakeFolder, clipId: string): number {
  const index = folder.takeClipIds.indexOf(clipId);
  return index < 0 ? 0 : index;
}

/** Top offset (px) for a take lane when its folder is expanded. */
export function takeLaneTopOffset(baseHeight: number, takeIndex: number): number {
  return takeIndex * takeLaneHeight(baseHeight);
}

export function laneClipHeight(baseHeight: number): number {
  const lane = takeLaneHeight(baseHeight);
  return Math.max(20, lane - 4);
}

export function projectHasExpandedTakeFolder(
  tracks: readonly TrackArrangementHeightInput[],
): boolean {
  return tracks.some((track) => track.takeFolders.some((folder) => folder.expanded));
}

export function trackHasExpandedTakeFolder(takeFolders: TrackTakeFolders): boolean {
  return takeFolders.some((folder) => folder.expanded);
}