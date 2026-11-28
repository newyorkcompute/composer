import { z } from "zod";

/**
 * Recording take folders and comps (project-persisted).
 *
 * Distinct from AI {@code PreviewTake} / preview transactions — these group
 * recorded (or overlapping) clips on a track into Logic-style take lanes and
 * optional region comps that select which take is audible over time.
 */

export const MAX_TAKE_FOLDERS_PER_TRACK = 64;
export const MAX_TAKES_PER_FOLDER = 64;
export const MAX_COMP_REGIONS_PER_FOLDER = 256;

export const TAKE_FOLDER_ID_PREFIX = "tf-";
export const COMP_REGION_ID_PREFIX = "cr-";
export const MAX_TAKE_FOLDER_ID_LENGTH = 128;

const idSchema = z.string().trim().min(1).max(MAX_TAKE_FOLDER_ID_LENGTH);
const beatSchema = z.number().finite().min(0).max(1_000_000);
const durationSchema = beatSchema.min(0.001);

export type TakeFolderId = string;
export type CompRegionId = string;

export interface CompRegion {
  id: CompRegionId;
  /** Absolute timeline start of the audible region. */
  startBeat: number;
  durationBeats: number;
  /** Must be one of the folder's take clip ids. */
  takeClipId: string;
}

export interface TakeFolder {
  id: TakeFolderId;
  startBeat: number;
  durationBeats: number;
  /** Lane order of take clips that belong to this folder. */
  takeClipIds: readonly string[];
  /** Fallback take when a beat is not covered by a comp region. */
  activeTakeClipId: string;
  /** When true, arrangement shows stacked take lanes. */
  expanded: boolean;
  /** Region comps; empty means the whole folder plays {@link activeTakeClipId}. */
  compRegions: readonly CompRegion[];
}

export type TrackTakeFolders = readonly TakeFolder[];

export const compRegionSchema = z.object({
  id: idSchema,
  startBeat: beatSchema,
  durationBeats: durationSchema,
  takeClipId: idSchema,
});

export const takeFolderSchema = z
  .object({
    id: idSchema,
    startBeat: beatSchema,
    durationBeats: durationSchema,
    takeClipIds: z.array(idSchema).min(1).max(MAX_TAKES_PER_FOLDER),
    activeTakeClipId: idSchema,
    expanded: z.boolean(),
    compRegions: z.array(compRegionSchema).max(MAX_COMP_REGIONS_PER_FOLDER),
  })
  .superRefine((folder, ctx) => {
    if (!folder.takeClipIds.includes(folder.activeTakeClipId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "activeTakeClipId must be one of takeClipIds",
        path: ["activeTakeClipId"],
      });
    }
    const takeSet = new Set(folder.takeClipIds);
    folder.compRegions.forEach((region, index) => {
      if (!takeSet.has(region.takeClipId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "comp region takeClipId must be one of takeClipIds",
          path: ["compRegions", index, "takeClipId"],
        });
      }
    });
  });

export const trackTakeFoldersSchema = z
  .array(takeFolderSchema)
  .max(MAX_TAKE_FOLDERS_PER_TRACK);

export function createDefaultTrackTakeFolders(): TrackTakeFolders {
  return [];
}

export function cloneTrackTakeFolders(
  folders: TrackTakeFolders,
): TakeFolder[] {
  return folders.map((folder) => ({
    ...folder,
    takeClipIds: [...folder.takeClipIds],
    compRegions: folder.compRegions.map((region) => ({ ...region })),
  }));
}

export function createTakeFolderId(prefix = TAKE_FOLDER_ID_PREFIX): TakeFolderId {
  const base = prefix.endsWith("-") ? prefix : `${prefix}-`;
  return `${base}${crypto.randomUUID()}`;
}

export function createCompRegionId(prefix = COMP_REGION_ID_PREFIX): CompRegionId {
  const base = prefix.endsWith("-") ? prefix : `${prefix}-`;
  return `${base}${crypto.randomUUID()}`;
}

export type TimedClipSpan = {
  id: string;
  startBeat: number;
  durationBeats: number;
};

export function rangesOverlap(
  aStart: number,
  aDuration: number,
  bStart: number,
  bDuration: number,
): boolean {
  const aEnd = aStart + aDuration;
  const bEnd = bStart + bDuration;
  return aStart < bEnd && bStart < aEnd;
}

export function unionRange(
  aStart: number,
  aDuration: number,
  bStart: number,
  bDuration: number,
): { startBeat: number; durationBeats: number } {
  const startBeat = Math.min(aStart, bStart);
  const endBeat = Math.max(aStart + aDuration, bStart + bDuration);
  return { startBeat, durationBeats: Math.max(0.001, endBeat - startBeat) };
}

export function findOverlappingTakeFolder(
  folders: TrackTakeFolders,
  startBeat: number,
  durationBeats: number,
): TakeFolder | undefined {
  return folders.find((folder) =>
    rangesOverlap(folder.startBeat, folder.durationBeats, startBeat, durationBeats),
  );
}

export function findOverlappingClip(
  clips: readonly TimedClipSpan[],
  startBeat: number,
  durationBeats: number,
  excludeClipIds?: ReadonlySet<string>,
): TimedClipSpan | undefined {
  return clips.find((clip) => {
    if (excludeClipIds?.has(clip.id)) return false;
    return rangesOverlap(clip.startBeat, clip.durationBeats, startBeat, durationBeats);
  });
}

/** Clip ids that are members of any take folder on the track. */
export function takeFolderMemberClipIds(
  folders: TrackTakeFolders,
): Set<string> {
  const ids = new Set<string>();
  for (const folder of folders) {
    for (const clipId of folder.takeClipIds) {
      ids.add(clipId);
    }
  }
  return ids;
}

/**
 * Resolve which take clip id is audible at an absolute beat inside a folder.
 * Comp regions win; otherwise {@link TakeFolder.activeTakeClipId}.
 */
export function resolveAudibleTakeClipId(
  folder: TakeFolder,
  absoluteBeat: number,
): string {
  for (const region of folder.compRegions) {
    if (
      rangesOverlap(
        region.startBeat,
        region.durationBeats,
        absoluteBeat,
        Number.EPSILON,
      )
    ) {
      return region.takeClipId;
    }
  }
  return folder.activeTakeClipId;
}

export type AudibleTakeSegment = {
  takeClipId: string;
  startBeat: number;
  durationBeats: number;
};

/**
 * Expand a take folder into contiguous audible segments across its span.
 * Comp regions are applied in array order (later regions overwrite earlier ones
 * where they overlap); gaps fall back to the active take.
 */
export function expandTakeFolderAudibleSegments(
  folder: TakeFolder,
): AudibleTakeSegment[] {
  const folderStart = folder.startBeat;
  const folderEnd = folder.startBeat + folder.durationBeats;
  if (folder.compRegions.length === 0) {
    return [
      {
        takeClipId: folder.activeTakeClipId,
        startBeat: folderStart,
        durationBeats: folder.durationBeats,
      },
    ];
  }

  type Boundary = { beat: number; takeClipId: string | null; kind: "start" | "end" };
  const events: Boundary[] = [];
  for (const region of folder.compRegions) {
    const start = Math.max(folderStart, region.startBeat);
    const end = Math.min(folderEnd, region.startBeat + region.durationBeats);
    if (end <= start) continue;
    events.push({ beat: start, takeClipId: region.takeClipId, kind: "start" });
    events.push({ beat: end, takeClipId: region.takeClipId, kind: "end" });
  }
  events.sort((a, b) => a.beat - b.beat || (a.kind === "end" ? -1 : 1));

  const segments: AudibleTakeSegment[] = [];
  let cursor = folderStart;
  const activeStack: string[] = [];

  const flush = (until: number) => {
    if (until <= cursor + 1e-12) {
      cursor = Math.max(cursor, until);
      return;
    }
    const takeClipId =
      activeStack.length > 0
        ? activeStack[activeStack.length - 1]!
        : folder.activeTakeClipId;
    const last = segments[segments.length - 1];
    if (last && last.takeClipId === takeClipId) {
      last.durationBeats = until - last.startBeat;
    } else {
      segments.push({
        takeClipId,
        startBeat: cursor,
        durationBeats: until - cursor,
      });
    }
    cursor = until;
  };

  for (const event of events) {
    if (event.beat > cursor) {
      flush(event.beat);
    }
    if (event.kind === "start" && event.takeClipId) {
      activeStack.push(event.takeClipId);
    } else if (event.kind === "end" && event.takeClipId) {
      const index = activeStack.lastIndexOf(event.takeClipId);
      if (index >= 0) activeStack.splice(index, 1);
    }
  }
  if (cursor < folderEnd) {
    flush(folderEnd);
  }

  return segments.filter((segment) => segment.durationBeats > 1e-9);
}

/** Whether a clip should be scheduled for playback given take-folder policy. */
export function isClipAudibleInTakeFolders(
  clipId: string,
  folders: TrackTakeFolders,
): boolean {
  const folder = folders.find((entry) => entry.takeClipIds.includes(clipId));
  if (!folder) return true;
  if (folder.compRegions.length === 0) {
    return clipId === folder.activeTakeClipId;
  }
  return expandTakeFolderAudibleSegments(folder).some(
    (segment) => segment.takeClipId === clipId,
  );
}

/** Audible absolute beat windows for a take clip inside its folder (if any). */
export function audibleWindowsForTakeClip(
  clipId: string,
  folders: TrackTakeFolders,
): AudibleTakeSegment[] {
  const folder = folders.find((entry) => entry.takeClipIds.includes(clipId));
  if (!folder) {
    return [];
  }
  return expandTakeFolderAudibleSegments(folder).filter(
    (segment) => segment.takeClipId === clipId,
  );
}

export function findTakeFolderForClip(
  folders: TrackTakeFolders,
  clipId: string,
): TakeFolder | undefined {
  return folders.find((folder) => folder.takeClipIds.includes(clipId));
}

export function removeClipFromTakeFolders(
  folders: TrackTakeFolders,
  clipId: string,
): TakeFolder[] {
  const next: TakeFolder[] = [];
  for (const folder of folders) {
    if (!folder.takeClipIds.includes(clipId)) {
      next.push(folder);
      continue;
    }
    const takeClipIds = folder.takeClipIds.filter((id) => id !== clipId);
    if (takeClipIds.length <= 1) {
      // Dissolve folder when fewer than two takes remain.
      continue;
    }
    const activeTakeClipId =
      folder.activeTakeClipId === clipId
        ? takeClipIds[takeClipIds.length - 1]!
        : folder.activeTakeClipId;
    next.push({
      ...folder,
      takeClipIds,
      activeTakeClipId,
      compRegions: folder.compRegions.filter((region) => region.takeClipId !== clipId),
    });
  }
  return next;
}

export function upsertTakeFolder(
  folders: TrackTakeFolders,
  folder: TakeFolder,
): TakeFolder[] {
  const index = folders.findIndex((entry) => entry.id === folder.id);
  if (index < 0) {
    return [...folders, folder];
  }
  const next = [...folders];
  next[index] = folder;
  return next;
}

/**
 * Build or extend a take folder when a new recording overlaps existing material.
 * Returns null when no folder change is needed (no overlap).
 */
export function planRecordingTakeFolder(args: {
  folders: TrackTakeFolders;
  clips: readonly TimedClipSpan[];
  newClipId: string;
  startBeat: number;
  durationBeats: number;
  /** Prefer naming the new take as active (Logic-like after punch). */
  activateNewTake?: boolean;
}): TakeFolder | null {
  const {
    folders,
    clips,
    newClipId,
    startBeat,
    durationBeats,
    activateNewTake = true,
  } = args;

  const members = takeFolderMemberClipIds(folders);
  const existingFolder = findOverlappingTakeFolder(folders, startBeat, durationBeats);
  if (existingFolder) {
    if (existingFolder.takeClipIds.includes(newClipId)) {
      return existingFolder;
    }
    const range = unionRange(
      existingFolder.startBeat,
      existingFolder.durationBeats,
      startBeat,
      durationBeats,
    );
    return {
      ...existingFolder,
      ...range,
      takeClipIds: [...existingFolder.takeClipIds, newClipId],
      activeTakeClipId: activateNewTake ? newClipId : existingFolder.activeTakeClipId,
      expanded: true,
    };
  }

  const overlapping = findOverlappingClip(clips, startBeat, durationBeats, members);
  if (!overlapping) {
    return null;
  }

  const range = unionRange(
    overlapping.startBeat,
    overlapping.durationBeats,
    startBeat,
    durationBeats,
  );
  return {
    id: createTakeFolderId(),
    ...range,
    takeClipIds: [overlapping.id, newClipId],
    activeTakeClipId: activateNewTake ? newClipId : overlapping.id,
    expanded: true,
    compRegions: [],
  };
}

/** Merge a swipe/comp selection into a folder's region list (overwrite overlaps). */
export function applyCompSwipe(
  folder: TakeFolder,
  input: {
    startBeat: number;
    durationBeats: number;
    takeClipId: string;
    regionId?: CompRegionId;
  },
): TakeFolder {
  if (!folder.takeClipIds.includes(input.takeClipId)) {
    return folder;
  }
  const swipeStart = Math.max(folder.startBeat, input.startBeat);
  const swipeEnd = Math.min(
    folder.startBeat + folder.durationBeats,
    input.startBeat + input.durationBeats,
  );
  if (swipeEnd <= swipeStart) {
    return folder;
  }

  const remaining: CompRegion[] = [];
  for (const region of folder.compRegions) {
    const regionEnd = region.startBeat + region.durationBeats;
    if (regionEnd <= swipeStart || region.startBeat >= swipeEnd) {
      remaining.push(region);
      continue;
    }
    if (region.startBeat < swipeStart) {
      remaining.push({
        ...region,
        durationBeats: swipeStart - region.startBeat,
      });
    }
    if (regionEnd > swipeEnd) {
      remaining.push({
        ...region,
        id: createCompRegionId(),
        startBeat: swipeEnd,
        durationBeats: regionEnd - swipeEnd,
      });
    }
  }

  remaining.push({
    id: input.regionId ?? createCompRegionId(),
    startBeat: swipeStart,
    durationBeats: swipeEnd - swipeStart,
    takeClipId: input.takeClipId,
  });
  remaining.sort((a, b) => a.startBeat - b.startBeat);

  return {
    ...folder,
    compRegions: remaining,
    activeTakeClipId: input.takeClipId,
  };
}

export const TAKE_LANE_HEIGHT_RATIO = 0.72;

export function trackRowHeightWithTakeFolders(
  baseHeight: number,
  folders: TrackTakeFolders,
): number {
  const expanded = folders.find((folder) => folder.expanded);
  if (!expanded) return baseHeight;
  const laneHeight = Math.max(28, Math.round(baseHeight * TAKE_LANE_HEIGHT_RATIO));
  return baseHeight + expanded.takeClipIds.length * laneHeight;
}
