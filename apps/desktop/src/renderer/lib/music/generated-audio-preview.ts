import { barBeats } from "@composer/song/time-signature";
import { fitClipWithinProject } from "@composer/song/clip-edit";
import { findFileHits } from "@/lib/audio/file-hits";
import { fitBeatGrid, type BeatGrid } from "@composer/listen/fit-beat-grid";
import { loadAudioDurationBeats } from "@/lib/editor/drop-import-audio";
import { buildTimedSectionPatches } from "@/lib/agent/plan-section-patches";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import {
  ALIGNMENT_TOLERANCE_BEATS,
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
  beatsToDurationSeconds,
  type BeatDetectionEvidence,
  type CompactAlignmentSummary,
} from "@composer/song/audio-clip-alignment";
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
} from "@composer/song";
import { assembleClipGenerationMetadata } from "@composer/song/music-generation-provenance";
import type { CompositionPlan } from "@composer/song/composition-plan";
import type { ImportedAudioFile } from "../../../shared/ipc";
import { buildGenerationSuccessMetadata } from "@/lib/music/audio-generation-preview";
import { placeOnBeatGrid, skipEmptyBars } from "@/lib/music/place-on-beat-grid";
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
  /** Leaves the selected track alone, which otherwise gets the audio. */
  onNewTrack?: boolean;
  description: string;
  /** Makes the project long enough for all of the audio, not just the bar range. */
  growProject?: boolean;
  commitOnlyPatches?: readonly ProjectPatch[];
}

export interface PlaceGeneratedAudioPreviewResult {
  trackName: string;
  clip: AudioClip;
  alignment: CompactAlignmentSummary;
  takes: ReadonlyArray<{ name: string; description?: string }>;
  /** Names of the sections that a full song brought with it. */
  sectionsAdded: readonly string[];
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

/** All services but ElevenLabs write a minimum length, however short the part that was asked for. */
function isLongerThanAsked(
  input: Pick<PlaceGeneratedAudioPreviewInput, "imported">,
): boolean {
  const provider = input.imported.generationSuccess?.provider;
  return provider !== undefined && provider !== "elevenlabs";
}

interface PartTiming {
  /** Null when the beats are unclear. */
  beatGrid: BeatGrid | null;
  /** Null when the audio is silent or could not be measured. */
  soundStartSeconds: number | null;
}

const UNKNOWN_TIMING: PartTiming = { beatGrid: null, soundStartSeconds: null };

/** Where the sound and the beats start in a part for a bar range that came back longer. */
async function measurePartTiming(
  input: AlignmentInput,
  tempoBpm: number,
): Promise<PartTiming> {
  if (input.fullSong || !isLongerThanAsked(input)) return UNKNOWN_TIMING;
  try {
    const { hits, soundStartSeconds } = await findFileHits(input.imported.assetPath);
    return { beatGrid: fitBeatGrid(hits, tempoBpm), soundStartSeconds };
  } catch {
    // The user has paid for this part, so add it even if it cannot be measured.
    return UNKNOWN_TIMING;
  }
}

/** Project length needed to hold the take. */
function resolvePlacementLengthBars(
  input: PlaceGeneratedAudioPreviewInput,
  project: Project,
  sourceEndBeat: number,
): number {
  const sourceEndBar = Math.ceil(
    sourceEndBeat / barBeats(project.timeSignature),
  );
  if (input.growProject) {
    // A few milliseconds of padding at the end of a file are not worth a bar.
    const audibleEndBar = Math.ceil(
      (sourceEndBeat - ALIGNMENT_TOLERANCE_BEATS) / barBeats(project.timeSignature),
    );
    return Math.max(project.lengthBars, input.barRange.endBar, audibleEndBar);
  }
  return Math.max(
    project.lengthBars,
    input.fullSong
      ? sourceEndBar
      : Math.min(sourceEndBar, input.barRange.endBar),
  );
}

/**
 * A take that came back longer than the bar range it was made for is cut to
 * that range. The rest stays in the clip's source.
 */
function resolvePlacementMode(
  input: AlignmentInput,
  analysis: AlignmentAnalysis,
  tempoBpm: number,
  evidence: BeatDetectionEvidence,
): AudioClipAlignmentMode {
  if (input.fullSong) return "keep";
  if (analysis.isOverrun && isLongerThanAsked(input)) return "trim";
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
  const targetTrack = input.onNewTrack ? undefined : (requestedTrack ?? selectedAudioTrack);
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
  measureTiming?: typeof measurePartTiming;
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
  const sourceDurationSeconds = beatsToDurationSeconds(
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
  const [beatEvidence, { beatGrid, soundStartSeconds }] = await Promise.all([
    detectBeatEvidence({
      assetPath: input.imported.assetPath,
      sourceDurationBeats: sourceDurationBeatsForDetection,
      tempoBpm: tempoForBeatDetection,
      beatsPerBar: barBeats(projectForBeatDetection.timeSignature),
      clipId,
      generationAtStart,
      getProjectGeneration: deps.getProjectGeneration,
    }).catch(() => UNAVAILABLE_BEAT_DETECTION_EVIDENCE),
    (deps.measureTiming ?? measurePartTiming)(input, tempoForBeatDetection),
  ]);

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
  const placedOnGrid =
    beatGrid &&
    placeOnBeatGrid({
      beatGrid,
      soundStartSeconds,
      sourceDurationSeconds,
      requestedDurationBeats,
      tempoBpm: projectAfterAwait.tempo,
      beatsPerBar: barBeats(projectAfterAwait.timeSignature),
      // Skipping the start of a sung part would lose its first words.
      canSkipStart: !input.imported.generationSuccess?.lyrics,
    });
  if (placedOnGrid) {
    return {
      projectAfterAwait,
      placementBeatEvidence,
      ...placedOnGrid,
    };
  }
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
  const secondsPerBeat = 60 / projectAfterAwait.tempo;
  const skippedSeconds = skipEmptyBars({
    soundStartSeconds,
    firstBeatSeconds: null,
    barSeconds: barBeats(projectAfterAwait.timeSignature) * secondsPerBeat,
    sourceDurationSeconds,
    partSeconds: requestedDurationBeats * secondsPerBeat,
  });
  return {
    projectAfterAwait,
    placementBeatEvidence,
    sourceDurationBeats,
    requestedDurationBeats,
    analysis,
    defaultMode,
    // The other modes play the whole file, which would bring the empty bars back.
    modeChoices: skippedSeconds
      ? [defaultMode]
      : listAlignmentModeChoices(
          analysis,
          projectAfterAwait.tempo,
          placementBeatEvidence,
          defaultMode,
        ),
    firstBeatOffset: skippedSeconds / secondsPerBeat,
  };
}

/** Alignment for audio that goes into an existing clip instead of a new one. */
export async function alignGeneratedTake(
  input: AlignmentInput,
  clipId: string,
  deps: PlaceGeneratedAudioPreviewDeps,
): Promise<{ alignment: AudioClipAlignment; firstBeatOffset: number }> {
  const {
    projectAfterAwait,
    placementBeatEvidence,
    analysis,
    defaultMode,
    firstBeatOffset,
  } = await resolveGeneratedAlignment(input, clipId, deps);
  return {
    alignment: buildAudioClipAlignment(
      defaultMode,
      analysis,
      projectAfterAwait.tempo,
      false,
      placementBeatEvidence,
    ),
    firstBeatOffset,
  };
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
    modeChoices,
    firstBeatOffset,
  } = await resolveGeneratedAlignment(input, clipId, deps);
  // Audio that starts after its first beat leaves a moment of silence.
  const silentBeats = Math.max(0, -firstBeatOffset);
  const { trackId, trackName, needsNewTrack, newTrack } = resolvePlacementTarget(
    projectAfterAwait,
    input,
  );
  const startBeat =
    input.barRange.startBar * barBeats(projectAfterAwait.timeSignature);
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

  const sections = buildTimedSectionPatches(
    deps.getStore(),
    (input.fullSong && input.imported.songSections) || [],
    {
      startBar: input.barRange.startBar,
      endBar: Math.ceil(
        (startBeat + sourceDurationBeats - ALIGNMENT_TOLERANCE_BEATS) / beatsPerBar,
      ),
      msPerBar: (beatsPerBar * 60_000) / projectAfterAwait.tempo,
    },
  );
  const commitOnlyPatches = [...(input.commitOnlyPatches ?? []), ...sections.patches];

  const takes: PreviewTake[] = [];
  let activeClip: AudioClip | null = null;
  let anyTimelineClamped = false;

  for (const mode of modeChoices) {
    const fitted = fitAlignedClip(
      startBeat + silentBeats,
      mode,
      sourceDurationBeats,
      requestedDurationBeats - silentBeats,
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
      sourceOffsetBeats: Math.max(0, firstBeatOffset),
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
      commitOnlyPatches,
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
    sectionsAdded: sections.accepted,
  };
}
