import { getActiveTake, patchesForPreviewApply } from "./store";
import type { PreviewTransaction, Project, ProjectPatch, TrackId } from "./types";

export type PreviewSummary = {
  takeName: string;
  description?: string;
  takeCount: number;
  trackNames: string[];
  clipCount: number;
  barRangeLabel: string | null;
  willCommitSections: boolean;
};

function trackNameForId(project: Project, trackId: TrackId): string | null {
  const track = project.tracks.find((candidate) => candidate.id === trackId);
  return track?.name ?? null;
}

function summarizePatches(
  project: Project,
  patches: readonly ProjectPatch[],
): Pick<PreviewSummary, "trackNames" | "clipCount" | "barRangeLabel"> {
  const trackIds = new Set<TrackId>();
  let clipCount = 0;
  let minBar: number | null = null;
  let maxBar: number | null = null;
  const beatsPerBar = project.timeSignature.beatsPerBar;

  for (const patch of patches) {
    if (
      patch.type === "addMidiClip" ||
      patch.type === "addAudioClip" ||
      patch.type === "replaceMidiClip" ||
      patch.type === "replaceAudioClip"
    ) {
      trackIds.add(patch.trackId);
      clipCount += 1;
      const startBar = Math.floor(patch.clip.startBeat / beatsPerBar);
      const endBar = Math.ceil(
        (patch.clip.startBeat + patch.clip.durationBeats) / beatsPerBar,
      );
      minBar = minBar === null ? startBar : Math.min(minBar, startBar);
      maxBar = maxBar === null ? endBar : Math.max(maxBar, endBar);
      continue;
    }
    if (patch.type === "addAudioTrack" || patch.type === "addMidiTrack") {
      trackIds.add(patch.track.id);
    }
  }

  const trackNames = [...trackIds]
    .map((trackId) => trackNameForId(project, trackId))
    .filter((name): name is string => name != null);

  const barRangeLabel =
    minBar !== null && maxBar !== null
      ? minBar === maxBar
        ? `bar ${minBar + 1}`
        : `bars ${minBar + 1}–${maxBar}`
      : null;

  return { trackNames, clipCount, barRangeLabel };
}

export function summarizePreview(
  committed: Project,
  preview: PreviewTransaction,
): PreviewSummary {
  const take = getActiveTake({ committed, preview, contentRevision: 0, past: [], future: [] });
  if (!take) {
    return {
      takeName: "Preview",
      takeCount: preview.takes.length,
      trackNames: [],
      clipCount: 0,
      barRangeLabel: null,
      willCommitSections: false,
    };
  }

  const visible = summarizePatches(committed, take.patches);
  const commitOnly = take.commitOnlyPatches ?? [];
  const willCommitSections = commitOnly.some((patch) => patch.type === "addSection");
  const combinedPatches = patchesForPreviewApply(take);
  const combined = summarizePatches(committed, combinedPatches);

  return {
    takeName: take.name,
    description: take.description,
    takeCount: preview.takes.length,
    trackNames:
      combined.trackNames.length > 0 ? combined.trackNames : visible.trackNames,
    clipCount: combined.clipCount > 0 ? combined.clipCount : visible.clipCount,
    barRangeLabel: combined.barRangeLabel ?? visible.barRangeLabel,
    willCommitSections,
  };
}
