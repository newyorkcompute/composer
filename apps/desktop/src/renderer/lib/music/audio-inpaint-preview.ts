import type { ImportedAudioFile } from "../../../shared/ipc";
import {
  assembleClipGenerationMetadata,
  parseMusicGenerationSuccessMetadata,
  type LyriaAudioGenerationMetadata,
  type MusicGenerationSuccessMetadata,
} from "@composer/desktop/shared/music-generation-provenance";
import type { CompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import type {
  AudioClip,
  BarRange,
  Project,
  ProjectPatch,
  TrackId,
} from "@/lib/project";

export interface AudioInpaintTarget {
  clipId: string;
  trackId: TrackId;
  barRange: BarRange;
}

export interface AudioInpaintPreviewResult {
  clip: AudioClip;
  patches: readonly ProjectPatch[];
}

export function buildAudioInpaintPreviewResult(input: {
  project: Project;
  target: AudioInpaintTarget;
  sourceClip: AudioClip;
  imported: ImportedAudioFile;
  userPrompt: string;
  barRange: BarRange;
  sourceWindowMs: { startMs: number; endMs: number };
  compositionPlan?: CompositionPlan;
  sourceProviderSongId?: string;
  generatedAt?: string;
}): AudioInpaintPreviewResult {
  const track = input.project.tracks.find(
    (candidate) => candidate.id === input.target.trackId,
  );
  if (!track || track.kind !== "audio") {
    throw new Error("The target audio track is no longer available.");
  }

  const musicLengthMs =
    input.sourceWindowMs.endMs - input.sourceWindowMs.startMs;

  const success = buildInpaintGenerationSuccessMetadata({
    imported: input.imported,
    compositionPlan: input.compositionPlan,
    sourceProviderSongId: input.sourceProviderSongId,
  });

  const generationMetadata = assembleClipGenerationMetadata({
    userPrompt: input.userPrompt,
    barRange: input.barRange,
    musicLengthMs,
    generatedAt: input.generatedAt,
    success,
    compositionPlan: input.compositionPlan,
  });

  // Lyria edits are spliced into a copy of the source file, so the clip keeps its
  // place in it. ElevenLabs returns only the clip's window.
  const isSplicedSource = generationMetadata.provider === "lyria";

  const clip: AudioClip = {
    ...input.sourceClip,
    id: input.sourceClip.id,
    trackId: input.sourceClip.trackId,
    assetPath: input.imported.assetPath,
    sourceOffsetBeats: isSplicedSource ? input.sourceClip.sourceOffsetBeats : 0,
    generationMetadata: isSplicedSource
      ? describeSplicedAudio(generationMetadata)
      : generationMetadata,
    name: input.sourceClip.name,
  };

  return {
    clip,
    patches: [
      {
        type: "replaceAudioClip",
        trackId: input.sourceClip.trackId,
        clipId: input.sourceClip.id,
        clip,
      },
    ],
  };
}

/**
 * The stored song ID names Lyria's own full re-creation, not the spliced audio.
 * Dropping it makes the next edit start from what the user actually hears.
 */
function describeSplicedAudio(
  metadata: LyriaAudioGenerationMetadata,
): LyriaAudioGenerationMetadata {
  const { providerSongId: _unsplicedSongId, ...rest } = metadata;
  return { ...rest, outputFormat: "audio/wav" };
}

function buildInpaintGenerationSuccessMetadata(input: {
  imported: ImportedAudioFile;
  compositionPlan?: CompositionPlan;
  sourceProviderSongId?: string;
}): MusicGenerationSuccessMetadata {
  const success = input.imported.generationSuccess;
  if (!success) {
    throw new Error("Inpainted audio is missing provenance metadata.");
  }
  if (success.provider !== "lyria" && !success.submittedCompositionPlan) {
    throw new Error("Inpainted audio is missing the submitted composition plan.");
  }

  return parseMusicGenerationSuccessMetadata({
    ...success,
    generationMode: "inpaint",
    ...(input.compositionPlan
      ? { submittedCompositionPlan: input.compositionPlan }
      : {}),
    ...(input.sourceProviderSongId
      ? { sourceProviderSongId: input.sourceProviderSongId }
      : {}),
  });
}
