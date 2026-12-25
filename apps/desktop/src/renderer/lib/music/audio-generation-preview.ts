import {
  type BarRange,
  type TrackId,
} from "@composer/song";
import type { ImportedAudioFile } from "../../../shared/ipc";
import {
  parseMusicGenerationSuccessMetadata,
  type MusicGenerationSuccessMetadata,
} from "@composer/song/music-generation-provenance";
import type { CompositionPlan } from "@composer/song/composition-plan";
import {
  DEFAULT_MUSIC_BAR_COUNT,
} from "./elevenlabs-generation";

export interface AudioGenerationTarget {
  trackId: TrackId;
  barRange: BarRange;
}

export function resolveAudioGenerationBarRange(input: {
  clickedBeat: number;
  beatsPerBar: number;
  projectLengthBars: number;
  selectedRange: BarRange | null;
}): BarRange {
  const clickedBar = Math.min(
    Math.floor(input.clickedBeat / input.beatsPerBar),
    Math.max(0, input.projectLengthBars - 1),
  );
  if (
    input.selectedRange &&
    clickedBar >= input.selectedRange.startBar &&
    clickedBar < input.selectedRange.endBar
  ) {
    return input.selectedRange;
  }
  return {
    startBar: clickedBar,
    endBar: Math.min(
      clickedBar + DEFAULT_MUSIC_BAR_COUNT,
      input.projectLengthBars,
    ),
  };
}

export function buildGenerationSuccessMetadata(input: {
  imported: ImportedAudioFile;
  providerPrompt?: string;
  compositionPlan?: CompositionPlan;
}): MusicGenerationSuccessMetadata {
  const success = input.imported.generationSuccess;
  if (!success) {
    throw new Error("Generated audio is missing provenance metadata.");
  }

  if (success.provider === "lyria") {
    return parseMusicGenerationSuccessMetadata({
      ...success,
      ...(input.providerPrompt || success.providerPrompt
        ? { providerPrompt: input.providerPrompt ?? success.providerPrompt }
        : {}),
    });
  }

  return parseMusicGenerationSuccessMetadata({
    ...success,
    ...(success.generationMode === "prompt"
      ? { providerPrompt: input.providerPrompt ?? success.providerPrompt }
      : {
          submittedCompositionPlan:
            input.compositionPlan ?? success.submittedCompositionPlan,
        }),
  });
}
