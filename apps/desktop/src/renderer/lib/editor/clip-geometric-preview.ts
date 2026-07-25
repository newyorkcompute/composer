import type { AudioClip, ClipId, MidiClip } from "@/lib/project";
import type { ClipGroupItem } from "./clip-edit";
import { MIN_CLIP_VISUAL_WIDTH_PX } from "./clip-edit";
import { beatToPx, previewScaledCssPx } from "./zoom";

export type GeometricClipDragMode = "move" | "loop-end" | "content-end";

export function isGeometricDragMode(mode: string): mode is GeometricClipDragMode {
  return mode === "move" || mode === "loop-end" || mode === "content-end";
}

export type ClipGeometricPreview = Pick<MidiClip | AudioClip, "startBeat" | "durationBeats">;

export function clipPreviewWidthStyle(durationBeats: number, pixelsPerBeat: number): string {
  return `max(${previewScaledCssPx(beatToPx(durationBeats, pixelsPerBeat))}, ${MIN_CLIP_VISUAL_WIDTH_PX}px)`;
}

export function paintGeometricClipPreview(
  element: HTMLElement,
  previewClip: ClipGeometricPreview,
  baselineClip: ClipGeometricPreview,
  pixelsPerBeat: number,
  mode: GeometricClipDragMode,
): void {
  if (mode === "move") {
    const deltaStartPx = beatToPx(
      previewClip.startBeat - baselineClip.startBeat,
      pixelsPerBeat,
    );
    if (deltaStartPx === 0) {
      element.style.removeProperty("transform");
    } else {
      element.style.transform = `translate3d(${previewScaledCssPx(deltaStartPx)}, 0, 0)`;
    }
    element.style.removeProperty("width");
  } else {
    element.style.width = clipPreviewWidthStyle(previewClip.durationBeats, pixelsPerBeat);
    element.style.removeProperty("transform");
  }
  element.classList.add("is-dragging");
}

export function clearGeometricClipPreview(
  element: HTMLElement,
  baseline: Pick<MidiClip | AudioClip, "durationBeats"> | null,
  pixelsPerBeat: number,
  mode: GeometricClipDragMode,
): void {
  element.style.removeProperty("transform");
  element.classList.remove("is-dragging");
  // React may skip style writes when props are unchanged after a cancelled resize.
  if (mode !== "move" && baseline) {
    element.style.width = clipPreviewWidthStyle(baseline.durationBeats, pixelsPerBeat);
  } else {
    element.style.removeProperty("width");
  }
}

export type MovePreviewEntry = {
  kind: "midi" | "audio";
  clip: MidiClip | AudioClip;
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
