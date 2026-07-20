import {
  buildClipDeletePatches,
  buildClipGroupMovePatches,
  buildDuplicateClipPatches,
  projectEndBeat,
  type ClipGroupItem,
  type DestinationTrackRef,
} from "@/lib/editor/clip-edit";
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
} from "@/lib/project";
import { createClipId, createNoteId } from "@/lib/project/helpers";

export type { ClipGroupItem };

export function destinationTracksFromProject(
  project: Project,
): DestinationTrackRef[] {
  return project.tracks.map((track) => ({
    id: track.id,
    kind: track.kind,
  }));
}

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
    if (track.kind !== "midi" && track.kind !== "audio") return;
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

export type RepeatClipPatchesResult =
  | { ok: true; patches: ProjectPatch[]; newClipIds: ClipId[] }
  | { ok: false; error: string };

export function buildRepeatClipPatches(input: {
  items: readonly ClipGroupItem[];
  count: number;
  destinationTracks: readonly DestinationTrackRef[];
  maxBeat: Beat;
  createClipId?: () => ClipId;
  createNoteId?: () => NoteId;
}): RepeatClipPatchesResult {
  if (input.items.length === 0) {
    return { ok: false, error: "No clips to repeat (check clipIds or selection)." };
  }
  if (input.count < 2) {
    return { ok: false, error: "count must be at least 2 (total instances including the original)." };
  }

  const nextClipId = input.createClipId ?? createClipId;
  const nextNoteId = input.createNoteId ?? createNoteId;
  const patches: ProjectPatch[] = [];
  const newClipIds: ClipId[] = [];

  for (const item of input.items) {
    const { startBeat, durationBeats } = item.clip;
    for (let copyIndex = 1; copyIndex < input.count; copyIndex += 1) {
      const anchorBeat = startBeat + copyIndex * durationBeats;
      const batch = buildDuplicateClipPatches({
        items: [item],
        anchorBeat,
        anchorTrackIndex: item.trackIndex,
        destinationTracks: input.destinationTracks,
        maxBeat: input.maxBeat,
        createClipId: nextClipId,
        createNoteId: nextNoteId,
      });
      if (!batch) {
        const endBeat = anchorBeat + durationBeats;
        return {
          ok: false,
          error: `Cannot place repeat copy at beat ${anchorBeat} (ends ${endBeat}); project ends at beat ${input.maxBeat}. Shorten count or extend the project length.`,
        };
      }
      patches.push(...batch.patches);
      newClipIds.push(...batch.newClipIds);
    }
  }

  if (patches.length === 0) {
    return { ok: false, error: "No repeat copies were created." };
  }

  return { ok: true, patches, newClipIds };
}

export function buildRenameClipPatches(
  item: ClipGroupItem,
  name: string,
): ProjectPatch[] {
  if (item.kind === "midi") {
    const clip = item.clip as MidiClip;
    return [
      {
        type: "replaceMidiClip",
        trackId: item.trackId,
        clipId: clip.id,
        clip: { ...clip, name },
      },
    ];
  }
  const clip = item.clip as AudioClip;
  return [
    {
      type: "replaceAudioClip",
      trackId: item.trackId,
      clipId: clip.id,
      clip: { ...clip, name },
    },
  ];
}

export function projectMaxBeat(project: Project): Beat {
  return projectEndBeat(project.lengthBars, project.timeSignature.beatsPerBar);
}

export function buildMoveClipsPatches(
  items: readonly ClipGroupItem[],
  deltaBeats: Beat,
  project: Project,
): ProjectPatch[] | null {
  return buildClipGroupMovePatches(
    items,
    deltaBeats,
    projectMaxBeat(project),
    null,
  );
}

export { buildClipDeletePatches };
