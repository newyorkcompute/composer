import type {
  AudioClip,
  Beat,
  ClipId,
  MidiClip,
  ProjectPatch,
  Track,
} from "@composer/song";
import {
  moveClipGroup,
  resolveDestinationTrack,
  type ClipGroupItem,
  type DestinationTrackRef,
} from "@composer/song/clip-edit";
import type { MovePreviewEntry } from "./clip-geometric-preview";

export function destinationTracksFromProject(
  tracks: readonly Track[],
): DestinationTrackRef[] {
  return tracks.map((track) => ({ id: track.id, kind: track.kind }));
}

export function resolveClipGroupTrackOffset(
  items: readonly ClipGroupItem[],
  anchorClipId: ClipId,
  destinationTrackIndex: number | null,
  destinationTracks: readonly DestinationTrackRef[],
): number {
  if (destinationTrackIndex === null) return 0;
  const anchor = items.find((item) => item.clip.id === anchorClipId);
  if (!anchor) return 0;

  const trackOffset = destinationTrackIndex - anchor.trackIndex;
  if (trackOffset === 0) return 0;
  return applyClipGroupTrackOffset(items, trackOffset, destinationTracks)
    ? trackOffset
    : 0;
}

export function applyClipGroupTrackOffset(
  items: readonly ClipGroupItem[],
  trackOffset: number,
  destinationTracks: readonly DestinationTrackRef[],
): ClipGroupItem[] | null {
  if (trackOffset === 0) return [...items];

  const next: ClipGroupItem[] = [];
  for (const item of items) {
    const destinationTrackId = resolveDestinationTrack(
      destinationTracks,
      item.trackIndex,
      trackOffset,
      item.kind,
    );
    if (!destinationTrackId) return null;
    next.push({
      ...item,
      trackId: destinationTrackId,
      trackIndex: item.trackIndex + trackOffset,
      clip: { ...item.clip, trackId: destinationTrackId },
    });
  }
  return next;
}

export type ClipGroupArrangementMove = {
  items: ClipGroupItem[];
  patches: ProjectPatch[];
};

export function buildClipGroupArrangementMove(input: {
  items: readonly ClipGroupItem[];
  rawDeltaBeats: Beat;
  maxBeat: Beat;
  snap: Beat | null;
  trackOffset: number;
  destinationTracks: readonly DestinationTrackRef[];
}): ClipGroupArrangementMove | null {
  if (input.items.length === 0) return null;

  const moved = moveClipGroup(
    input.items,
    input.rawDeltaBeats,
    input.maxBeat,
    input.snap,
  );
  const timedItems = moved?.items ?? [...input.items];
  const relocated = applyClipGroupTrackOffset(
    timedItems,
    input.trackOffset,
    input.destinationTracks,
  );
  if (!relocated) return null;

  const patches: ProjectPatch[] = [];
  for (let index = 0; index < input.items.length; index += 1) {
    const source = input.items[index];
    const next = relocated[index];
    if (!source || !next) return null;

    if (next.trackId === source.trackId) {
      if (next.clip === source.clip) continue;
      if (next.kind === "midi") {
        patches.push({
          type: "replaceMidiClip",
          trackId: source.trackId,
          clipId: source.clip.id,
          clip: next.clip as MidiClip,
        });
      } else {
        patches.push({
          type: "replaceAudioClip",
          trackId: source.trackId,
          clipId: source.clip.id,
          clip: next.clip as AudioClip,
        });
      }
      continue;
    }

    if (next.kind === "midi") {
      patches.push({
        type: "relocateMidiClip",
        fromTrackId: source.trackId,
        toTrackId: next.trackId,
        clip: next.clip as MidiClip,
      });
    } else {
      patches.push({
        type: "relocateAudioClip",
        fromTrackId: source.trackId,
        toTrackId: next.trackId,
        clip: next.clip as AudioClip,
      });
    }
  }

  if (patches.length === 0) return null;
  return { items: relocated, patches };
}

export function previewMapFromClipGroupItems(
  items: readonly ClipGroupItem[],
): Map<ClipId, MovePreviewEntry> {
  const next = new Map<ClipId, MovePreviewEntry>();
  for (const item of items) {
    next.set(item.clip.id, { kind: item.kind, clip: item.clip });
  }
  return next;
}

export function clipsForTrackWithMovePreview(
  track: Track,
  tracks: readonly Track[],
  movePreviewByClipId: ReadonlyMap<ClipId, MovePreviewEntry> | null,
): readonly (MidiClip | AudioClip)[] {
  if (!movePreviewByClipId || movePreviewByClipId.size === 0) {
    return track.clips;
  }

  const clips: (MidiClip | AudioClip)[] = [];
  const seen = new Set<ClipId>();

  for (const clip of track.clips) {
    const preview = movePreviewByClipId.get(clip.id);
    if (preview && preview.clip.trackId !== track.id) continue;
    clips.push(preview?.clip ?? clip);
    seen.add(clip.id);
  }

  for (const sourceTrack of tracks) {
    if (sourceTrack.id === track.id) continue;
    for (const clip of sourceTrack.clips) {
      if (seen.has(clip.id)) continue;
      const preview = movePreviewByClipId.get(clip.id);
      if (!preview || preview.clip.trackId !== track.id) continue;
      clips.push(preview.clip);
      seen.add(clip.id);
    }
  }

  return clips;
}
