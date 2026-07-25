import { projectEndBeat, snapBeatForMode, type SnapMode } from "@/lib/editor/clip-edit";
import { resolveDropImportPlacement } from "@/lib/editor/drop-import-position";
import type { Beat, ElevenLabsAudioGenerationMetadata, TrackId } from "@/lib/project";

export type DropImportOptions = {
  startBeat?: Beat;
  /** Prefer this track when it matches the import kind; otherwise create a new track. */
  preferTrackId?: TrackId;
  /** Marks a matching track created or confirmed earlier in this import batch. */
  plannedTrackKind?: "midi" | "audio";
  /** When true, always create a new track of the import kind. */
  forceNewTrack?: boolean;
  /** Optional persisted provenance for generated audio imports. */
  generationMetadata?: ElevenLabsAudioGenerationMetadata;
};

export function resolveDropImportOptions(
  clientX: number,
  clientY: number,
  params: {
    clipScroll: Pick<
      HTMLElement,
      "getBoundingClientRect" | "scrollLeft" | "scrollTop"
    > | null;
    trackScroll: Pick<HTMLElement, "getBoundingClientRect" | "scrollTop"> | null;
    pixelsPerBeat: number;
    trackRowHeight: number;
    lengthBars: number;
    beatsPerBar: number;
    tracks: ReadonlyArray<{ id: TrackId }>;
    snapMode: SnapMode;
  },
): DropImportOptions {
  const placement = resolveDropImportPlacement(clientX, clientY, {
    clipScroll: params.clipScroll,
    trackScroll: params.trackScroll,
    pixelsPerBeat: params.pixelsPerBeat,
    trackRowHeight: params.trackRowHeight,
    maxBeat: projectEndBeat(params.lengthBars, params.beatsPerBar),
    trackCount: params.tracks.length,
  });

  const startBeat =
    placement.startBeat === null
      ? undefined
      : snapBeatForMode(
          placement.startBeat,
          params.snapMode,
          params.beatsPerBar,
        );

  if (!placement.overArrangement) {
    return { startBeat };
  }

  if (placement.trackIndex === null) {
    return { startBeat, forceNewTrack: true };
  }

  const track = params.tracks[placement.trackIndex];
  return {
    startBeat,
    preferTrackId: track?.id,
    // Wrong kind under the pointer → create a matching new track.
    forceNewTrack: track === undefined,
  };
}
