import { trackAtRow, type ArrangementRow } from "@/lib/editor/arrangement-rows";
import { projectEndBeat, snapBeatForMode, type SnapMode } from "@composer/song/clip-edit";
import { resolveDropImportPlacement } from "@/lib/editor/drop-import-position";
import type { Beat, ElevenLabsAudioGenerationMetadata, TrackId } from "@composer/song";

export type ArrangementDropGuide = {
  startBeat: Beat;
  /** Null when the pointer is below existing rows and the drop creates a track. */
  rowIndex: number | null;
};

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

export function resolveArrangementDrop(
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
    rows: readonly ArrangementRow[];
    snapMode: SnapMode;
  },
): { options: DropImportOptions; guide: ArrangementDropGuide | null } {
  const placement = resolveDropImportPlacement(clientX, clientY, {
    clipScroll: params.clipScroll,
    trackScroll: params.trackScroll,
    pixelsPerBeat: params.pixelsPerBeat,
    trackRowHeight: params.trackRowHeight,
    maxBeat: projectEndBeat(params.lengthBars, params.beatsPerBar),
    rowCount: params.rows.length,
  });

  // The first sound starts the song, wherever in the empty grid it lands.
  const isFirstSound = params.rows.every(({ kind }) => kind === "effect") && placement.overArrangement;
  const startBeat = isFirstSound
    ? 0
    : placement.startBeat === null
      ? undefined
      : snapBeatForMode(
          placement.startBeat,
          params.snapMode,
          params.beatsPerBar,
        );

  const guide: ArrangementDropGuide | null =
    placement.overArrangement && startBeat !== undefined
      ? { startBeat, rowIndex: placement.rowIndex }
      : null;

  if (!placement.overArrangement) {
    return { options: { startBeat }, guide };
  }

  if (placement.rowIndex === null) {
    return { options: { startBeat, forceNewTrack: true }, guide };
  }

  const track = trackAtRow(params.rows, placement.rowIndex);
  return {
    options: {
      startBeat,
      preferTrackId: track?.id,
      // Wrong kind under the pointer → create a matching new track.
      forceNewTrack: track === null,
    },
    guide,
  };
}

export function resolveDropImportOptions(
  clientX: number,
  clientY: number,
  params: Parameters<typeof resolveArrangementDrop>[2],
): DropImportOptions {
  return resolveArrangementDrop(clientX, clientY, params).options;
}
