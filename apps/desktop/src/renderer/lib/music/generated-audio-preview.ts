import { barBeats } from "@composer/desktop/shared/time-signature";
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
  type AlignmentAnalysis,
  type AudioClipAlignment,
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
  type AudioTrack,
  type BarRange,
  type PreviewTake,
  type Project,
  type ProjectPatch,
} from "@/lib/project";
import { assembleClipGenerationMetadata } from "@composer/desktop/shared/music-generation-provenance";
import type { CompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import type { ImportedAudioFile } from "../../../shared/ipc";
import { buildGenerationSuccessMetadata } from "@/lib/music/audio-generation-preview";
import { registerPendingPreviewAsset } from "@/lib/music/pending-preview-assets";
import {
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
  /** Keep the whole take and lengthen the project to hold it. */
  fullSong?: boolean;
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

function sourceDurationSecondsFromBeats(
  durationBeats: number,
  tempoBpm: number,
): number {
  return (durationBeats * 60) / tempoBpm;
}

function sourceDurationBeatsFromSeconds(
  durationSeconds: number,
  tempoBpm: number,
): number {
  return (durationSeconds * tempoBpm) / 60;
}

function reconcilePlacementBeatEvidence(
  evidence: BeatDetectionEvidence,
  detectionTempoBpm: number,
  currentTempoBpm: number,
): BeatDetectionEvidence {
  if (detectionTempoBpm === currentTempoBpm) {
    return evidence;
  }
  return UNAVAILABLE_BEAT_DETECTION_EVIDENCE;
}

function isLyriaTake(
  input: Pick<PlaceGeneratedAudioPreviewInput, "imported">,
): boolean {
  return input.imported.generationSuccess?.provider === "lyria";
}

/** Project length needed to hold the take. Only Lyria takes lengthen it. */
function resolvePlacementLengthBars(
  input: PlaceGeneratedAudioPreviewInput,
  project: Project,
  sourceEndBeat: number,
): number {
  if (!isLyriaTake(input)) return project.lengthBars;
  const sourceEndBar = Math.ceil(
    sourceEndBeat / barBeats(project.timeSignature),
  );
  return Math.max(
    project.lengthBars,
    input.fullSong
      ? sourceEndBar
      : Math.min(sourceEndBar, input.barRange.endBar),
  );
}

/**
 * Lyria picks its own length (a clip is always 30 seconds), so a take made for
 * a bar range is cut to that range. The rest stays in the clip's source.
 */
function resolvePlacementMode(
  input: AlignmentInput,
  analysis: AlignmentAnalysis,
  tempoBpm: number,
  evidence: BeatDetectionEvidence,
): AudioClipAlignmentMode {
  if (input.fullSong) return "keep";
  if (analysis.isOverrun && isLyriaTake(input)) return "trim";
  return resolveDefaultAlignmentMode(analysis, tempoBpm, evidence);
}

interface ResolvedPlacementTarget {
  newTrack: ReturnType<typeof createEmptyAudioTrack> | null;
  trackId: string;
  trackName: string;
  needsNewTrack: boolean;
}

function resolvePlacementTarget(
  project: Project,
  input: PlaceGeneratedAudioPreviewInput,
): ResolvedPlacementTarget {
  const requestedTrack = input.trackId
    ? project.tracks.find(
        (track): track is AudioTrack =>
          track.id === input.trackId && track.kind === "audio",
      )
    : undefined;
  const selectedAudioTrack = project.selection.trackIds
    .map((id) => project.tracks.find((track) => track.id === id))
    .find((track): track is AudioTrack => track?.kind === "audio");
  const targetTrack = requestedTrack ?? selectedAudioTrack;
  const newTrack = targetTrack ? null : createEmptyAudioTrack(input.clipName);
  const trackId = targetTrack?.id ?? newTrack!.id;
  const trackName = targetTrack
    ? targetTrack.name
    : `${newTrack!.name} (new track)`;

  return {
    newTrack,
    trackId,
    trackName,
    needsNewTrack: newTrack != null,
  };
}

export interface PlaceGeneratedAudioPreviewDeps extends ChatToolDeps {
  detectBeatEvidence?: (
    input: DetectGeneratedAudioBeatEvidenceInput,
  ) => Promise<BeatDetectionEvidence>;
}

type AlignmentInput = Pick<
  PlaceGeneratedAudioPreviewInput,
  "imported" | "barRange" | "maxDurationBeats" | "fullSong"
>;

/** Measures generated audio and picks how it should line up with the project. */
async function resolveGeneratedAlignment(
  input: AlignmentInput,
  clipId: string,
  deps: PlaceGeneratedAudioPreviewDeps,
) {
  const generationAtStart = deps.getProjectGeneration();
  const projectAtStart = deps.getStore().committed;
  const initialTempo = projectAtStart.tempo;

  const sourceDurationBeatsAtInitialTempo = await loadAudioDurationBeats(
    input.imported.url,
    initialTempo,
  );
  const sourceDurationSeconds = sourceDurationSecondsFromBeats(
    sourceDurationBeatsAtInitialTempo,
    initialTempo,
  );

  assertGeneratedAudioPreviewGenerationFresh(
    generationAtStart,
    deps.getProjectGeneration,
  );

  const projectForBeatDetection = deps.getStore().committed;
  const tempoForBeatDetection = projectForBeatDetection.tempo;
  const sourceDurationBeatsForDetection = sourceDurationBeatsFromSeconds(
    sourceDurationSeconds,
    tempoForBeatDetection,
  );

  const detectBeatEvidence = deps.detectBeatEvidence ?? detectGeneratedAudioBeatEvidence;
  let beatEvidence: BeatDetectionEvidence;
  try {
    beatEvidence = await detectBeatEvidence({
      assetPath: input.imported.assetPath,
      sourceDurationBeats: sourceDurationBeatsForDetection,
      tempoBpm: tempoForBeatDetection,
      beatsPerBar: barBeats(projectForBeatDetection.timeSignature),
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

  const projectAfterAwait = deps.getStore().committed;
  const placementBeatEvidence = reconcilePlacementBeatEvidence(
    beatEvidence,
    tempoForBeatDetection,
    projectAfterAwait.tempo,
  );
  const sourceDurationBeats = sourceDurationBeatsFromSeconds(
    sourceDurationSeconds,
    projectAfterAwait.tempo,
  );
  const requestedDurationBeats =
    input.maxDurationBeats ??
    (input.barRange.endBar - input.barRange.startBar) *
      barBeats(projectAfterAwait.timeSignature);
  const analysis = analyzeGridDurationDrift({
    sourceDurationBeats,
    requestedDurationBeats,
    tempoBpm: projectAfterAwait.tempo,
  });

  const defaultMode = resolvePlacementMode(
    input,
    analysis,
    projectAfterAwait.tempo,
    placementBeatEvidence,
  );
  return {
    projectAfterAwait,
    placementBeatEvidence,
    sourceDurationBeats,
    requestedDurationBeats,
    analysis,
    defaultMode,
  };
}

/** Alignment for audio that goes into an existing clip instead of a new one. */
export async function alignGeneratedTake(
  input: AlignmentInput,
  clipId: string,
  deps: PlaceGeneratedAudioPreviewDeps,
): Promise<AudioClipAlignment> {
  const { projectAfterAwait, placementBeatEvidence, analysis, defaultMode } =
    await resolveGeneratedAlignment(input, clipId, deps);
  return buildAudioClipAlignment(
    defaultMode,
    analysis,
    projectAfterAwait.tempo,
    false,
    placementBeatEvidence,
  );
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
  const clipId = createClipId("audio-ai");
  const {
    projectAfterAwait,
    placementBeatEvidence,
    sourceDurationBeats,
    requestedDurationBeats,
    analysis,
    defaultMode,
  } = await resolveGeneratedAlignment(input, clipId, deps);
  const { trackId, trackName, needsNewTrack, newTrack } = resolvePlacementTarget(
    projectAfterAwait,
    input,
  );
  const startBeat =
    input.barRange.startBar * barBeats(projectAfterAwait.timeSignature);
  const modeChoices = listAlignmentModeChoices(
    analysis,
    projectAfterAwait.tempo,
    placementBeatEvidence,
    defaultMode,
  );
  const beatsPerBar = barBeats(projectAfterAwait.timeSignature);
  const lengthBars = resolvePlacementLengthBars(
    input,
    projectAfterAwait,
    startBeat + sourceDurationBeats,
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
      lengthBars,
      beatsPerBar,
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
      placementBeatEvidence,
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
    if (lengthBars > projectAfterAwait.lengthBars) {
      patches.push({ type: "extendProject", lengthBars });
    }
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
          placementBeatEvidence,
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
    placementBeatEvidence,
    defaultMode,
  );

  deps.dispatch({
    type: "MERGE_PREVIEW",
    transaction: {
      takes,
      autoApply: true,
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
