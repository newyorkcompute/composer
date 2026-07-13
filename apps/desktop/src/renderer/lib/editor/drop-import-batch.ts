import { projectEndBeat } from "@/lib/editor/clip-edit";
import type { Beat } from "@/lib/project";

export type DropImportKind = "midi" | "audio";

export type DropImportBatchOptions = {
  startBeat?: Beat;
  preferTrackId?: string;
  plannedTrackKind?: DropImportKind;
  forceNewTrack?: boolean;
};

export type DropImportBatchState = {
  /** Tracks created by this batch, keyed by import kind. */
  plannedTrackIds: Partial<Record<DropImportKind, string>>;
  /** Next beat for sequential placement on the same track. */
  nextSequentialBeat?: Beat;
  /** Whether the batch targets separate new tracks per file. */
  separateTracks: boolean;
};

export function createDropImportBatchState(
  dropOptions: DropImportBatchOptions,
): DropImportBatchState {
  return {
    separateTracks: dropOptions.forceNewTrack === true,
    nextSequentialBeat: dropOptions.startBeat,
    plannedTrackIds: {},
  };
}

/**
 * Resolve per-file drop options for a multi-file batch.
 * - forceNewTrack drops: each file on its own new track at the same start beat.
 * - same-row drops: sequential horizontal placement without overlap.
 */
export function resolveBatchFileOptions(
  state: DropImportBatchState,
  dropOptions: DropImportBatchOptions,
  fileIndex: number,
  kind?: DropImportKind,
): DropImportBatchOptions {
  if (fileIndex === 0) {
    return { ...dropOptions };
  }

  if (state.separateTracks) {
    return {
      startBeat: dropOptions.startBeat,
      forceNewTrack: true,
    };
  }

  return {
    startBeat: state.nextSequentialBeat ?? dropOptions.startBeat,
    preferTrackId:
      (kind && state.plannedTrackIds[kind]) ?? dropOptions.preferTrackId,
    plannedTrackKind:
      kind && state.plannedTrackIds[kind] ? kind : undefined,
    forceNewTrack: false,
  };
}

export function recordBatchClipPlacement(
  state: DropImportBatchState,
  placement: {
    trackId: string;
    kind: DropImportKind;
    startBeat: Beat;
    durationBeats: Beat;
  },
): DropImportBatchState {
  if (state.separateTracks) {
    return state;
  }

  return {
    ...state,
    plannedTrackIds: {
      ...state.plannedTrackIds,
      [placement.kind]: placement.trackId,
    },
    nextSequentialBeat: placement.startBeat + placement.durationBeats,
  };
}

/**
 * Fit a clip inside the project timeline. Returns null when it cannot fit at all.
 * Partial overlap at the right edge clamps duration instead of extending the project.
 */
export function fitClipWithinProject(
  startBeat: Beat,
  durationBeats: Beat,
  lengthBars: number,
  beatsPerBar: number,
): { startBeat: Beat; durationBeats: Beat } | null {
  if (durationBeats <= 0) return null;

  const endBeat = projectEndBeat(lengthBars, beatsPerBar);
  if (startBeat >= endBeat) return null;

  const maxDuration = endBeat - startBeat;
  const fittedDuration = Math.min(durationBeats, maxDuration);
  if (fittedDuration <= 0) return null;

  return {
    startBeat,
    durationBeats: fittedDuration,
  };
}
