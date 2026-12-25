import {
  isPreviewOnlyClip,
  type AudioClip,
  type Beat,
  type ClipId,
  type MidiClip,
  type NoteId,
  type Project,
  type ProjectPatch,
  type ProjectStore,
} from "@composer/song";
import {
  buildAudioSplitPatches,
  buildMidiSplitPatches,
  type ClipGroupItem,
} from "@composer/song/clip-edit";
import { createClipId, createNoteId } from "@composer/song/helpers";

export function resolveClipGroupItems(
  project: Project,
  store: ProjectStore,
  clipIds?: string[],
): ClipGroupItem[] {
  const ids =
    clipIds && clipIds.length > 0
      ? new Set(clipIds)
      : new Set(project.selection.clipIds);
  if (ids.size === 0) return [];

  const items: ClipGroupItem[] = [];
  project.tracks.forEach((track, trackIndex) => {
    for (const clip of track.clips) {
      if (!ids.has(clip.id)) continue;
      if (isPreviewOnlyClip(store, track.id, clip.id)) continue;
      items.push({
        kind: track.kind,
        trackId: track.id,
        trackIndex,
        clip,
      });
    }
  });
  return items;
}

const EPSILON = 1e-6;

export function buildSplitClipsPatches(
  items: readonly ClipGroupItem[],
  splitBeat: Beat,
  options: {
    createClipId?: () => ClipId;
    createNoteId?: () => NoteId;
  } = {},
): { patches: ProjectPatch[]; newClipIds: ClipId[]; splitCount: number } {
  const nextClipId = options.createClipId ?? createClipId;
  const nextNoteId = options.createNoteId ?? createNoteId;
  const patches: ProjectPatch[] = [];
  const newClipIds: ClipId[] = [];
  let splitCount = 0;

  for (const item of items) {
    if (item.clip.locked) continue;

    const clipEnd = item.clip.startBeat + item.clip.durationBeats;
    if (
      splitBeat <= item.clip.startBeat + EPSILON ||
      splitBeat >= clipEnd - EPSILON
    ) {
      continue;
    }

    const splitPatches =
      item.kind === "midi"
        ? buildMidiSplitPatches(
            item.trackId,
            item.clip as MidiClip,
            splitBeat,
            { createClipId: nextClipId, createNoteId: nextNoteId },
          )
        : buildAudioSplitPatches(
            item.trackId,
            item.clip as AudioClip,
            splitBeat,
            nextClipId,
          );

    if (!splitPatches) continue;

    patches.push(...splitPatches);
    splitCount += 1;
    for (const patch of splitPatches) {
      if (patch.type === "addMidiClip" || patch.type === "addAudioClip") {
        newClipIds.push(patch.clip.id);
      }
    }
  }

  return { patches, newClipIds, splitCount };
}
