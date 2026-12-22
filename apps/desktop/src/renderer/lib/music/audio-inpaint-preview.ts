import type { ImportedAudioFile } from "../../../shared/ipc";
import {
  assembleClipGenerationMetadata,
  parseMusicGenerationSuccessMetadata,
  type MusicGenerationSuccessMetadata,
} from "@composer/desktop/shared/music-generation-provenance";
import type { CompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import type { AudioClip, BarRange, TrackId } from "@/lib/project";
import type { GeneratedTake } from "./add-generated-take";

export interface AudioInpaintTarget {
  clipId: string;
  trackId: TrackId;
  barRange: BarRange;
}

/** The edited audio as a take of the clip it was made from. */
export function buildInpaintTake(input: {
  sourceClip: AudioClip;
  imported: ImportedAudioFile;
  userPrompt: string;
  barRange: BarRange;
  sourceWindowMs: { startMs: number; endMs: number };
  compositionPlan?: CompositionPlan;
  sourceProviderSongId?: string;
  generatedAt?: string;
}): GeneratedTake {
  const generationMetadata = assembleClipGenerationMetadata({
    userPrompt: input.userPrompt,
    barRange: input.barRange,
    musicLengthMs: input.sourceWindowMs.endMs - input.sourceWindowMs.startMs,
    generatedAt: input.generatedAt,
    success: buildInpaintGenerationSuccessMetadata({
      imported: input.imported,
      compositionPlan: input.compositionPlan,
      sourceProviderSongId: input.sourceProviderSongId,
    }),
    compositionPlan: input.compositionPlan,
  });

  // Lyria edits are spliced into a copy of the source file, so the clip keeps its
  // place in it. ElevenLabs returns only the clip's window.
  const isSplicedSource = generationMetadata.provider === "lyria";
  return {
    assetPath: input.imported.assetPath,
    sourceOffsetBeats: isSplicedSource ? input.sourceClip.sourceOffsetBeats : 0,
    alignment: input.sourceClip.alignment,
    generationMetadata: isSplicedSource
      ? { ...generationMetadata, outputFormat: "audio/wav" }
      : generationMetadata,
  };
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
