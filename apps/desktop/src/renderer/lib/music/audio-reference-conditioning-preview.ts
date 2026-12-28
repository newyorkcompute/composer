import { alignAtNaturalSpeed } from "@composer/song/audio-clip-alignment";
import { barBeats } from "@composer/song/time-signature";
import type { ImportedAudioFile } from "../../../shared/ipc";
import {
  assembleClipGenerationMetadata,
  parseElevenLabsAudioGenerationMetadata,
  parseMusicGenerationSuccessMetadata,
  type ConditioningReferenceStrength,
  type MusicGenerationSuccessMetadata,
} from "@composer/song/music-generation-provenance";
import type { CompositionPlan } from "@composer/song/composition-plan";
import type {
  AudioClip,
  BarRange,
  Project,
  ProjectPatch,
  TrackId,
} from "@composer/song";
import {
  createClipId,
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
} from "@composer/song";

export interface AudioReferenceConditioningTarget {
  clipId: string;
  trackId: TrackId;
  barRange: BarRange;
}

export interface AudioReferenceConditioningPreviewResult {
  clip: AudioClip;
  patches: readonly ProjectPatch[];
}

export function buildAudioReferenceConditioningPreviewResult(input: {
  project: Project;
  targetTrackId?: TrackId;
  outputBarRange: BarRange;
  imported: ImportedAudioFile;
  /** Of the clip, and of its track when that is new. */
  name: string;
  userPrompt: string;
  outputDurationMs: number;
  compositionPlan?: CompositionPlan;
  sourceClip: AudioClip;
  sourceProviderSongId?: string;
  referenceRangeMs: { startMs: number; endMs: number };
  conditionStrength: ConditioningReferenceStrength;
  generatedAt?: string;
}): AudioReferenceConditioningPreviewResult {
  const beatsPerBar = barBeats(input.project.timeSignature);
  const startBeat = input.outputBarRange.startBar * beatsPerBar;
  const targetDurationBeats =
    (input.outputBarRange.endBar - input.outputBarRange.startBar) * beatsPerBar;
  const projectEndBeat = input.project.lengthBars * beatsPerBar;
  if (startBeat + targetDurationBeats > projectEndBeat) {
    throw new Error("Generated audio does not fit in the project timeline.");
  }

  const requestedTrack = input.targetTrackId
    ? input.project.tracks.find(
        (track) => track.id === input.targetTrackId && track.kind === "audio",
      )
    : undefined;

  const patches: ProjectPatch[] = [];
  let trackId = requestedTrack?.id;
  if (!trackId) {
    const track = createEmptyAudioTrack(input.name);
    trackId = track.id;
    patches.push({ type: "addAudioTrack", track });
  }

  const success = buildReferenceConditioningGenerationSuccessMetadata({
    imported: input.imported,
    compositionPlan: input.compositionPlan,
    sourceProviderSongId: input.sourceProviderSongId,
  });

  const assembled = assembleClipGenerationMetadata({
    userPrompt: input.userPrompt,
    barRange: input.outputBarRange,
    musicLengthMs: input.outputDurationMs,
    generatedAt: input.generatedAt,
    success,
    compositionPlan: input.compositionPlan,
    sourceClipId: input.sourceClip.id,
  });
  const generationMetadata =
    assembled.provider === "elevenlabs" && input.sourceProviderSongId
      ? parseElevenLabsAudioGenerationMetadata({
          ...assembled,
          conditioningReference: {
            identity: input.sourceProviderSongId,
            rangeMs: input.referenceRangeMs,
            strength: input.conditionStrength,
          },
        })
      : assembled;

  const clip: AudioClip = {
    id: createClipId("audio-ref"),
    trackId,
    name: input.name,
    startBeat,
    durationBeats: targetDurationBeats,
    assetPath: input.imported.assetPath,
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    alignment: alignAtNaturalSpeed(
      "stretch",
      input.outputDurationMs / 1000,
      input.project.tempo,
    ),
    generationMetadata,
  };

  patches.push({ type: "addAudioClip", trackId, clip });

  return { clip, patches };
}

function buildReferenceConditioningGenerationSuccessMetadata(input: {
  imported: ImportedAudioFile;
  compositionPlan?: CompositionPlan;
  sourceProviderSongId?: string;
}): MusicGenerationSuccessMetadata {
  const success = input.imported.generationSuccess;
  if (!success) {
    throw new Error("Conditioned audio is missing provenance metadata.");
  }
  if (success.provider !== "lyria" && !success.submittedCompositionPlan) {
    throw new Error("Conditioned audio is missing the submitted composition plan.");
  }

  return parseMusicGenerationSuccessMetadata({
    ...success,
    generationMode: "referenceConditioning",
    ...(input.compositionPlan
      ? { submittedCompositionPlan: input.compositionPlan }
      : {}),
    ...(input.sourceProviderSongId
      ? { sourceProviderSongId: input.sourceProviderSongId }
      : {}),
  });
}
