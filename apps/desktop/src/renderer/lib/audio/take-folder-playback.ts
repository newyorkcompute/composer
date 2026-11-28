import {
  audibleWindowsForTakeClip,
  findTakeFolderForClip,
  isClipAudibleInTakeFolders,
  type TrackTakeFolders,
} from "@composer/desktop/shared/take-folders";

export type BeatWindow = {
  startBeat: number;
  durationBeats: number;
};

export function filterClipsForTakeFolders<T extends { id: string }>(
  track: { takeFolders: TrackTakeFolders },
  clips: readonly T[],
): T[] {
  return clips.filter((clip) =>
    isClipAudibleInTakeFolders(clip.id, track.takeFolders),
  );
}

export function intersectBeatWindows(
  a: BeatWindow,
  b: BeatWindow,
): BeatWindow | null {
  const start = Math.max(a.startBeat, b.startBeat);
  const end = Math.min(
    a.startBeat + a.durationBeats,
    b.startBeat + b.durationBeats,
  );
  if (end <= start + 1e-12) return null;
  return { startBeat: start, durationBeats: end - start };
}

/**
 * Timeline beats where a clip (or iteration span) should be heard, accounting
 * for take-folder active take and comp regions.
 */
export function audiblePlaybackWindowsForSpan(
  clipId: string,
  spanStartBeat: number,
  spanDurationBeats: number,
  folders: TrackTakeFolders,
): BeatWindow[] {
  const span: BeatWindow = {
    startBeat: spanStartBeat,
    durationBeats: spanDurationBeats,
  };
  const folder = findTakeFolderForClip(folders, clipId);
  if (!folder) {
    return [span];
  }
  if (folder.compRegions.length === 0) {
    if (clipId !== folder.activeTakeClipId) {
      return [];
    }
    return [span];
  }
  const segments = audibleWindowsForTakeClip(clipId, folders);
  const windows: BeatWindow[] = [];
  for (const segment of segments) {
    const hit = intersectBeatWindows(span, segment);
    if (hit) {
      windows.push(hit);
    }
  }
  return windows;
}

export function audibleScheduleSlices(
  clipId: string,
  spanStartBeat: number,
  spanDurationBeats: number,
  folders: TrackTakeFolders,
  scheduleFromBeat: number,
  scheduleUntilBeat: number,
): BeatWindow[] {
  const schedule: BeatWindow = {
    startBeat: scheduleFromBeat,
    durationBeats: Math.max(0, scheduleUntilBeat - scheduleFromBeat),
  };
  const windows = audiblePlaybackWindowsForSpan(
    clipId,
    spanStartBeat,
    spanDurationBeats,
    folders,
  );
  const slices: BeatWindow[] = [];
  for (const window of windows) {
    const hit = intersectBeatWindows(window, schedule);
    if (hit) slices.push(hit);
  }
  return slices;
}

export function clipAudibleInScheduleRange(
  clipId: string,
  spanStartBeat: number,
  spanDurationBeats: number,
  folders: TrackTakeFolders,
  scheduleFromBeat: number,
  scheduleUntilBeat: number,
): boolean {
  return (
    audibleScheduleSlices(
      clipId,
      spanStartBeat,
      spanDurationBeats,
      folders,
      scheduleFromBeat,
      scheduleUntilBeat,
    ).length > 0
  );
}