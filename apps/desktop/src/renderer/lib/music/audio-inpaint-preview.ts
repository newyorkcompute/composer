import { sourceMsPerBeat } from "../../../shared/music-inpaint-range";
import type { ImportedAudioFile } from "../../../shared/ipc";
import {
  assembleClipGenerationMetadata,
  parseMusicGenerationSuccessMetadata,
  type MusicGenerationSuccessMetadata,
} from "@composer/song/music-generation-provenance";
import type { CompositionPlan } from "@composer/song/composition-plan";
import type { AudioClip, BarRange, TrackId } from "@composer/song";
import type { GeneratedTake } from "./add-generated-take";
import { toInpaintClipContext } from "./inpaint-selection";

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
  /** The song's tempo when `sourceWindowMs` was worked out. */
  tempoBpm: number;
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

  // A Lyria edit is a copy of the whole source file, so the clip keeps its place in it.
  // An ElevenLabs edit starts at the clip's window, less than a millisecond before the clip.
  const isWholeSource = generationMetadata.provider === "lyria";
  const windowStartBeats =
    input.sourceWindowMs.startMs /
    sourceMsPerBeat(toInpaintClipContext(input.sourceClip), input.tempoBpm);
  return {
    assetPath: input.imported.assetPath,
    sourceOffsetBeats: isWholeSource
      ? input.sourceClip.sourceOffsetBeats
      : Math.max(0, input.sourceClip.sourceOffsetBeats - windowStartBeats),
    alignment: input.sourceClip.alignment,
    generationMetadata: isWholeSource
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
