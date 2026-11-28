import type { AudioClipControlKind } from "@/lib/editor/audio-clip-control-keyboard";
import type { ClipGroupItem } from "@/lib/editor/clip-edit";
import type {
  AudioClip,
  ClipId,
  MidiClip,
  Selection,
  Track,
  TrackId,
} from "@/lib/project";

export type ClipDragMode =
  | "move"
  | "loop-end"
  | "content-end"
  | "trim-start"
  | "trim-end"
  | "fade-in"
  | "fade-out";

const AUDIO_EDIT_MODES: readonly ClipDragMode[] = [
  "trim-start",
  "trim-end",
  "fade-in",
  "fade-out",
];

const MIDI_EDGE_EDIT_MODES: readonly ClipDragMode[] = ["loop-end", "content-end"];

export function isAudioEditMode(mode: ClipDragMode): boolean {
  return AUDIO_EDIT_MODES.includes(mode);
}

export function isMidiEdgeEditMode(mode: ClipDragMode): boolean {
  return MIDI_EDGE_EDIT_MODES.includes(mode);
}

export type MarqueeRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export function buildClipGroupItems(tracks: readonly Track[]): ClipGroupItem[] {
  const items: ClipGroupItem[] = [];
  tracks.forEach((track, trackIndex) => {
    if (track.kind === "aux") return;
    for (const clip of track.clips) {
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

export function selectionForClipIds(
  tracks: readonly Track[],
  clipIds: readonly ClipId[],
): Pick<Selection, "trackIds" | "clipIds" | "noteIds"> {
  const selected = new Set(clipIds);
  const trackIds = new Set<TrackId>();
  for (const track of tracks) {
    for (const clip of track.clips) {
      if (selected.has(clip.id)) {
        trackIds.add(track.id);
      }
    }
  }
  return {
    trackIds: [...trackIds],
    clipIds: [...clipIds],
    noteIds: [],
  };
}

export function applyClipClickSelection(
  clipId: ClipId,
  trackId: TrackId,
  tracks: readonly Track[],
  selection: Selection,
  additive: boolean,
): Selection {
  if (!additive) {
    return {
      ...selection,
      ...selectionForClipIds(tracks, [clipId]),
    };
  }

  const hasClip = selection.clipIds.includes(clipId);
  const clipIds = hasClip
    ? selection.clipIds.filter((id) => id !== clipId)
    : [...selection.clipIds, clipId];

  return {
    ...selection,
    ...selectionForClipIds(tracks, clipIds),
  };
}

export function applyMarqueeClipSelection(
  existingIds: readonly ClipId[],
  marqueeIds: readonly ClipId[],
  additive: boolean,
): ClipId[] {
  if (!additive) return [...marqueeIds];

  const next = new Set(existingIds);
  for (const id of marqueeIds) {
    if (next.has(id)) next.delete(id);
    else next.add(id);
  }
  return [...next];
}

export function normalizeMarqueeRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  bounds: { width: number; height: number },
): MarqueeRect {
  const left = Math.max(0, Math.min(x1, x2));
  const top = Math.max(0, Math.min(y1, y2));
  const right = Math.min(bounds.width, Math.max(x1, x2));
  const bottom = Math.min(bounds.height, Math.max(y1, y2));
  return {
    left,
    top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

export function findClipOverlappingBeat(
  track: Track,
  beat: number,
): MidiClip | AudioClip | null {
  for (const clip of track.clips) {
    const endBeat = clip.startBeat + clip.durationBeats;
    if (beat >= clip.startBeat && beat < endBeat) {
      return clip;
    }
  }
  return null;
}

export function resolveClipFromElement(
  element: HTMLElement,
  tracks: readonly Track[],
): { track: Track; clip: MidiClip | AudioClip } | null {
  const clipElement = element.closest("[data-clip-id]") as HTMLElement | null;
  if (!clipElement) return null;

  const clipId = clipElement.dataset.clipId as ClipId | undefined;
  const trackId = clipElement.dataset.trackId as TrackId | undefined;
  if (!clipId || !trackId) return null;

  const track = tracks.find((candidate) => candidate.id === trackId);
  if (!track) return null;

  const clip = track.clips.find((candidate) => candidate.id === clipId);
  if (!clip) return null;

  return { track, clip };
}

export function isClipDragMode(value: string): value is ClipDragMode {
  return (
    value === "move" ||
    value === "loop-end" ||
    value === "content-end" ||
    value === "trim-start" ||
    value === "trim-end" ||
    value === "fade-in" ||
    value === "fade-out"
  );
}

export function isAudioClipControlKind(value: string): value is AudioClipControlKind {
  return (
    value === "trim-start" ||
    value === "trim-end" ||
    value === "loop-end" ||
    value === "fade-in" ||
    value === "fade-out"
  );
}
