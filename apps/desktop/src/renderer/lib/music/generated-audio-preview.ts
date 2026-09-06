import { fitClipWithinProject } from "@/lib/editor/clip-edit";
import { loadAudioDurationBeats } from "@/lib/editor/drop-import-audio";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import {
  analyzeGridDurationDrift,
  alignmentModeLabel,
  buildAlignmentTakeDescription,
  buildAudioClipAlignment,
  buildCompactAlignmentSummary,
  listAlignmentModeChoices,
  resolveClipDurationBeatsForMode,
  resolveDefaultAlignmentMode,
  UNAVAILABLE_BEAT_DETECTION_EVIDENCE,
  type AudioClipAlignmentMode,
  type BeatDetectionEvidence,
  type CompactAlignmentSummary,
} from "@composer/desktop/shared/audio-clip-alignment";
import {
  detectGeneratedAudioBeatEvidence,
  type DetectGeneratedAudioBeatEvidenceInput,
} from "@/lib/music/generated-audio-beat-detection";
import {
  createClipId,
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  type AudioClip,
  type BarRange,
  type PreviewTake,
  type ProjectPatch,
} from "@/lib/project";
import { assembleClipGenerationMetadata } from "@composer/desktop/shared/music-generation-provenance";
import type { CompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import type { ImportedAudioFile } from "../../../shared/ipc";
import { buildGenerationSuccessMetadata } from "@/lib/music/audio-generation-preview";
import { registerPendingPreviewAsset } from "@/lib/music/pending-preview-assets";
import {
  assertGeneratedAudioPreviewContentFresh,
  assertGeneratedAudioPreviewGenerationFresh,
} from "@/lib/music/generated-audio-preview-stale";

export interface PlaceGeneratedAudioPreviewInput {
  imported: ImportedAudioFile;
  clipName: string;
  userPrompt: string;
  providerPrompt?: string;
  compositionPlan?: CompositionPlan;
  musicLengthMs: number;
  barRange: BarRange;
  maxDurationBeats?: number;
  trackId?: string;
  description: string;
  commitOnlyPatches?: readonly ProjectPatch[];
}

export interface PlaceGeneratedAudioPreviewResult {
  trackName: string;
  clip: AudioClip;
  alignment: CompactAlignmentSummary;
  takes: ReadonlyArray<{ name: string; description?: string }>;
}

function fitAlignedClip(
  startBeat: number,
  mode: AudioClipAlignmentMode,
  sourceDurationBeats: number,
  requestedDurationBeats: number,
  lengthBars: number,
  beatsPerBar: number,
): { startBeat: number; durationBeats: number; timelineClamped: boolean } | null {
  const targetDurationBeats = resolveClipDurationBeatsForMode(
    mode,
    sourceDurationBeats,
    requestedDurationBeats,
  );
  const fitted = fitClipWithinProject(
    startBeat,
    targetDurationBeats,
    lengthBars,
    beatsPerBar,
  );
  if (!fitted) {
    return null;
  }
  return {
    ...fitted,
    timelineClamped: fitted.durationBeats < targetDurationBeats,
  };
}

function buildPreviewTakeId(
  clipId: string,
  mode: AudioClipAlignmentMode,
): string {
  return `take-audio-align-${mode}-${clipId}`;
}

export interface PlaceGeneratedAudioPreviewDeps extends ChatToolDeps {
  detectBeatEvidence?: (
    input: DetectGeneratedAudioBeatEvidenceInput,
  ) => Promise<BeatDetectionEvidence>;
}

/**
 * Places freshly generated audio as preview clip(s) on an audio track
 * (creating one when needed) and registers the staged asset for cleanup
 * if the user rejects the preview.
 */
export async function placeGeneratedAudioPreview(
  input: PlaceGeneratedAudioPreviewInput,
  deps: PlaceGeneratedAudioPreviewDeps,
): Promise<PlaceGeneratedAudioPreviewResult> {
  const generationAtStart = deps.getProjectGeneration();
  const contentRevisionAtStart = deps.getStore().contentRevision;
  const project = deps.getStore().committed;

  const sourceDurationBeats = await loadAudioDurationBeats(
    input.imported.url,
    project.tempo,
  );

  assertGeneratedAudioPreviewGenerationFresh(
    generationAtStart,
    deps.getProjectGeneration,
  );
  assertGeneratedAudioPreviewContentFresh(contentRevisionAtStart, deps.getStore);

  const freshProject = deps.getStore().committed;
  const requestedTrack = input.trackId
    ? freshProject.tracks.find(
        (track) => track.id === input.trackId && track.kind === "audio",
      )
    : undefined;
  const selectedAudioTrack = freshProject.selection.trackIds
    .map((id) => freshProject.tracks.find((track) => track.id === id))
    .find((track) => track?.kind === "audio");
  const targetTrack = requestedTrack ?? selectedAudioTrack;

  const newTrack = targetTrack ? null : createEmptyAudioTrack(input.clipName);
  const trackId = targetTrack?.id ?? newTrack!.id;
  const trackName = targetTrack
    ? targetTrack.name
    : `${newTrack!.name} (new track)`;
  const needsNewTrack = newTrack != null;

  const startBeat =
    input.barRange.startBar * freshProject.timeSignature.beatsPerBar;
  const requestedDurationBeats =
    input.maxDurationBeats ??
    (input.barRange.endBar - input.barRange.startBar) *
      freshProject.timeSignature.beatsPerBar;
  const analysis = analyzeGridDurationDrift({
    sourceDurationBeats,
    requestedDurationBeats,
    tempoBpm: freshProject.tempo,
  });

  const clipId = createClipId("audio-ai");
  const detectBeatEvidence = deps.detectBeatEvidence ?? detectGeneratedAudioBeatEvidence;
  let beatEvidence: BeatDetectionEvidence = UNAVAILABLE_BEAT_DETECTION_EVIDENCE;
  try {
    beatEvidence = await detectBeatEvidence({
      assetPath: input.imported.assetPath,
      sourceDurationBeats,
      tempoBpm: freshProject.tempo,
      beatsPerBar: freshProject.timeSignature.beatsPerBar,
      clipId,
      generationAtStart,
      getProjectGeneration: deps.getProjectGeneration,
    });
  } catch {
    beatEvidence = UNAVAILABLE_BEAT_DETECTION_EVIDENCE;
  }

  assertGeneratedAudioPreviewGenerationFresh(
    generationAtStart,
    deps.getProjectGeneration,
  );
  assertGeneratedAudioPreviewContentFresh(contentRevisionAtStart, deps.getStore);

  const projectAfterAwait = deps.getStore().committed;
  const modeChoices = listAlignmentModeChoices(analysis, projectAfterAwait.tempo, beatEvidence);
  const defaultMode = resolveDefaultAlignmentMode(
    analysis,
    projectAfterAwait.tempo,
    beatEvidence,
  );

  const generationMetadata = assembleClipGenerationMetadata({
    userPrompt: input.userPrompt,
    barRange: input.barRange,
    musicLengthMs: input.musicLengthMs,
    success: buildGenerationSuccessMetadata({
      imported: input.imported,
      providerPrompt: input.providerPrompt,
      compositionPlan: input.compositionPlan,
    }),
    providerPrompt: input.providerPrompt,
    compositionPlan: input.compositionPlan,
  });

  const takes: PreviewTake[] = [];
  let activeClip: AudioClip | null = null;
  let anyTimelineClamped = false;

  for (const mode of modeChoices) {
    const fitted = fitAlignedClip(
      startBeat,
      mode,
      sourceDurationBeats,
      requestedDurationBeats,
      projectAfterAwait.lengthBars,
      projectAfterAwait.timeSignature.beatsPerBar,
    );
    if (!fitted) {
      throw new Error("Generated audio does not fit in the project timeline.");
    }
    anyTimelineClamped = anyTimelineClamped || fitted.timelineClamped;

    const alignment = buildAudioClipAlignment(
      mode,
      analysis,
      projectAfterAwait.tempo,
      fitted.timelineClamped,
      beatEvidence,
    );
    const clip: AudioClip = {
      id: clipId,
      trackId,
      name: input.clipName,
      startBeat: fitted.startBeat,
      durationBeats: fitted.durationBeats,
      assetPath: input.imported.assetPath,
      locked: false,
      ...DEFAULT_AUDIO_CLIP_FIELDS,
      generationMetadata,
      alignment,
    };

    const patches: ProjectPatch[] = [];
    if (needsNewTrack && newTrack) {
      patches.push({ type: "addAudioTrack", track: newTrack });
    }
    patches.push({ type: "addAudioClip", trackId, clip });

    const isDefault = mode === defaultMode;
    takes.push({
      id: buildPreviewTakeId(clipId, mode),
      name: alignmentModeLabel(mode),
      description: [
        input.description,
        buildAlignmentTakeDescription(
          mode,
          analysis,
          fitted.timelineClamped,
          isDefault,
          beatEvidence,
          projectAfterAwait.tempo,
          alignment.sourceSecondsPerBeat,
        ),
      ].join(" · "),
      patches,
      commitOnlyPatches: input.commitOnlyPatches,
    });

    if (isDefault) {
      activeClip = clip;
    }
  }

  if (!activeClip) {
    throw new Error("Generated audio alignment preview is missing a default take.");
  }

  const alignment = buildCompactAlignmentSummary(
    analysis,
    modeChoices,
    projectAfterAwait.tempo,
    anyTimelineClamped,
    beatEvidence,
  );

  deps.dispatch({
    type: "MERGE_PREVIEW",
    transaction: {
      takes,
      activeTakeId: buildPreviewTakeId(clipId, defaultMode),
    },
  });
  registerPendingPreviewAsset(input.imported.assetPath, deps.getProjectGeneration());

  return {
    trackName,
    clip: activeClip,
    alignment,
    takes: takes.map((take) => ({
      name: take.name,
      description: take.description,
    })),
  };
}
