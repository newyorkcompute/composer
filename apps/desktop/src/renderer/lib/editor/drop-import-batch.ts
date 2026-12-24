import type { Beat } from "@composer/song";
import type { DropImportOptions } from "./drop-import-options";

export type DropImportKind = "midi" | "audio";

export type DropImportBatchState = {
  /** Tracks created by this batch, keyed by import kind. */
  plannedTrackIds: Partial<Record<DropImportKind, string>>;
  /** Next beat for sequential placement on the same track. */
  nextSequentialBeat?: Beat;
  /** Whether the batch targets separate new tracks per file. */
  separateTracks: boolean;
};

export function createDropImportBatchState(
  dropOptions: DropImportOptions,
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
  dropOptions: DropImportOptions,
  fileIndex: number,
  kind?: DropImportKind,
): DropImportOptions {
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
    /** Left out when the file is spread over several tracks. */
    trackId?: string;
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
