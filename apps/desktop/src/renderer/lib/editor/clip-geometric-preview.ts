import type { AudioClip, ClipId, MidiClip } from "@composer/song";
import type { ClipGroupItem } from "@composer/song/clip-edit";
import { beatToPx, previewScaledCssPx } from "./zoom";

export const MIN_CLIP_VISUAL_WIDTH_PX = 24;

/** From the start of a clip to the start of the next one in its track, or Infinity. */
export function beatsToNextClip(
  { startBeat }: Pick<MidiClip | AudioClip, "startBeat">,
  clips: readonly Pick<MidiClip | AudioClip, "startBeat">[],
): number {
  return clips.reduce(
    (nearest, other) =>
      other.startBeat > startBeat ? Math.min(nearest, other.startBeat - startBeat) : nearest,
    Infinity,
  );
}

export type GeometricClipDragMode = "move" | "loop-end" | "content-end";

export function isGeometricDragMode(mode: string): mode is GeometricClipDragMode {
  return mode === "move" || mode === "loop-end" || mode === "content-end";
}

export function clipPreviewWidthStyle(durationBeats: number, pixelsPerBeat: number): string {
  return `max(${previewScaledCssPx(beatToPx(durationBeats, pixelsPerBeat))}, ${MIN_CLIP_VISUAL_WIDTH_PX}px)`;
}

export type MovePreviewEntry = {
  kind: "midi" | "audio";
  clip: MidiClip | AudioClip;
  /** The clip before it moved. It looks the same, so only the place has to be drawn again. */
  movedFrom?: MidiClip | AudioClip;
};

export function previewClipIdKey(previews: ReadonlyMap<ClipId, MovePreviewEntry>): string {
  return [...previews.keys()].sort().join("\0");
}

export interface BaselinePreviewDragSource {
  mode: string;
  clipId: ClipId;
  moveItems: readonly ClipGroupItem[];
  midiSourceClip: MidiClip | null;
  audioSourceClip?: AudioClip | null;
}

export function buildBaselinePreviewMap(
  drag: BaselinePreviewDragSource,
  clipIds: Iterable<ClipId>,
): Map<ClipId, MovePreviewEntry> {
  const idSet = new Set(clipIds);
  const map = new Map<ClipId, MovePreviewEntry>();

  if (drag.mode === "move") {
    for (const item of drag.moveItems) {
      if (idSet.has(item.clip.id)) {
        map.set(item.clip.id, { kind: item.kind, clip: item.clip });
      }
    }
    return map;
  }

  if (drag.midiSourceClip && idSet.has(drag.clipId)) {
    map.set(drag.clipId, { kind: "midi", clip: drag.midiSourceClip });
  }

  if (drag.audioSourceClip && idSet.has(drag.clipId)) {
    map.set(drag.clipId, { kind: "audio", clip: drag.audioSourceClip });
  }
  return map;
}
