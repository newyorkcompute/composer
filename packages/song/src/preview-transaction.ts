import { findAudioTrack, findMidiTrack, getActiveTake, resolveProject } from "./helpers";
import type {
  PreviewTake,
  PreviewTransaction,
  Project,
  ProjectPatch,
  ProjectStore,
  TrackId,
} from "./types";

/** Merges active preview patches onto new takes so layered requests accumulate. */
export function mergePreviewTransaction(
  activeTake: PreviewTake | null,
  transaction: PreviewTransaction,
): PreviewTransaction {
  if (!activeTake) return transaction;
  const takes: PreviewTake[] = transaction.takes.map((take) => ({
    ...take,
    patches: [...activeTake.patches, ...take.patches],
    commitOnlyPatches: [
      ...(activeTake.commitOnlyPatches ?? []),
      ...(take.commitOnlyPatches ?? []),
    ],
  }));
  return { takes, activeTakeId: transaction.activeTakeId };
}

/** Merges active preview patches onto new takes so layered requests accumulate. */
export function mergeIntoPreview(
  store: ProjectStore,
  transaction: PreviewTransaction,
): PreviewTransaction {
  return mergePreviewTransaction(getActiveTake(store), transaction);
}

/** Whether the chat has added this track in a turn that still runs. */
export function isStagedTrack(store: ProjectStore, trackId: TrackId): boolean {
  return (
    getActiveTake(store)?.patches.some(
      (patch) =>
        (patch.type === "addMidiTrack" || patch.type === "addAudioTrack") &&
        patch.track.id === trackId,
    ) ?? false
  );
}

/** Applies an edit to the settings of the staged tracks. Their clips and the rest of the song stay. */
export function withStagedTracks(
  store: ProjectStore,
  edit: (project: Project) => Project,
): ProjectStore {
  if (!store.preview) return store;
  const edited = edit(resolveProject(store));
  return withStagedPatches(store, (patches) =>
    patches.map((patch) => {
      if (patch.type === "addMidiTrack") {
        const track = findMidiTrack(edited, patch.track.id);
        return track ? { ...patch, track: { ...track, clips: patch.track.clips } } : patch;
      }
      if (patch.type === "addAudioTrack") {
        const track = findAudioTrack(edited, patch.track.id);
        return track ? { ...patch, track: { ...track, clips: patch.track.clips } } : patch;
      }
      return patch;
    }),
  );
}

/** Drops mutes that the chat staged for tracks, as splitting one into stems does, so they can't undo the user's own. */
export function withoutStagedMutes(
  store: ProjectStore,
  trackIds: readonly TrackId[],
): ProjectStore {
  return withStagedPatches(store, (patches) =>
    patches.filter((patch) => patch.type !== "setTrackMute" || !trackIds.includes(patch.trackId)),
  );
}

function withStagedPatches(
  store: ProjectStore,
  change: (patches: readonly ProjectPatch[]) => readonly ProjectPatch[],
): ProjectStore {
  const active = getActiveTake(store);
  if (!store.preview || !active) return store;
  const takes = store.preview.takes.map((take) =>
    take === active ? { ...take, patches: change(take.patches) } : take,
  );
  return { ...store, preview: { ...store.preview, takes } };
}
