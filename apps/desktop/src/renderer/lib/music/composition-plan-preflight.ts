import { barBeats } from "@composer/desktop/shared/time-signature";
import { fitClipWithinProject } from "@/lib/editor/clip-edit";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { BarRange, Project } from "@/lib/project";
import {
  estimateBarsFromDurationMs,
  exceedsPlacementBars,
  getUnsupportedPlanMessage,
  validateGenerationOnlyPlan,
} from "@composer/desktop/shared/composition-plan-editor-model";
import type { CompositionPlan, CompositionPlanGenerationChunk } from "@composer/desktop/shared/music-generation-schema";

export interface CompositionPlanPreflightInput {
  project: Project;
  compositionPlan: CompositionPlan;
  startBar: number;
  trackId?: string;
  audioTarget?: AudioGenerationTarget | null;
}

export type CompositionPlanPreflightResult =
  | {
      ok: true;
      barRange: BarRange;
      totalMs: number;
      msPerBar: number;
      generationChunks: CompositionPlanGenerationChunk[];
    }
  | { ok: false; reason: string };

export function preflightCompositionPlanGeneration(
  input: CompositionPlanPreflightInput,
): CompositionPlanPreflightResult {
  const unsupported = getUnsupportedPlanMessage(input.compositionPlan);
  if (unsupported) {
    return { ok: false, reason: unsupported };
  }

  if (!validateGenerationOnlyPlan(input.compositionPlan)) {
    return { ok: false, reason: "The composition plan is invalid." };
  }

  const generationChunks = input.compositionPlan.chunks.filter(
    (chunk): chunk is CompositionPlanGenerationChunk => chunk.kind === "generation",
  );
  if (generationChunks.length === 0) {
    return { ok: false, reason: "The composition plan has no generation sections." };
  }

  const { project } = input;
  const startBar = input.startBar;
  if (!Number.isInteger(startBar) || startBar < 0) {
    return { ok: false, reason: "Start bar must be a non-negative integer." };
  }
  if (startBar >= project.lengthBars) {
    return { ok: false, reason: "Start bar is past the end of the project." };
  }

  if (input.trackId) {
    const track = project.tracks.find((candidate) => candidate.id === input.trackId);
    if (!track || track.kind !== "audio") {
      return { ok: false, reason: "The target track must be an audio track." };
    }
  }

  const totalMs = generationChunks.reduce((sum, chunk) => sum + chunk.durationMs, 0);
  const beatsPerBar = barBeats(project.timeSignature);
  const msPerBar = (beatsPerBar * 60_000) / project.tempo;
  const totalBars = Math.max(1, Math.round(totalMs / msPerBar));
  const barRange: BarRange = { startBar, endBar: startBar + totalBars };

  const estimatedBars = estimateBarsFromDurationMs(
    totalMs,
    project.tempo,
    beatsPerBar,
  );
  const placementEndBar = input.audioTarget?.barRange.endBar;
  if (
    exceedsPlacementBars({
      startBar,
      estimatedBars,
      projectLengthBars: project.lengthBars,
      placementEndBar,
    })
  ) {
    return {
      ok: false,
      reason: placementEndBar != null
        ? `Estimated plan length exceeds the selected placement (bars ${startBar + 1}–${placementEndBar}).`
        : "Estimated plan length exceeds the project timeline.",
    };
  }

  const estimatedBeats = (totalMs / 60_000) * project.tempo;
  const startBeat = startBar * beatsPerBar;
  const fitted = fitClipWithinProject(
    startBeat,
    estimatedBeats,
    project.lengthBars,
    beatsPerBar,
  );
  if (!fitted) {
    return {
      ok: false,
      reason: "The composition plan does not fit in the project timeline at the chosen start bar.",
    };
  }

  return {
    ok: true,
    barRange,
    totalMs,
    msPerBar,
    generationChunks,
  };
}
