import { MusicGenerationError } from "@composer/ai-music/errors";
import {
  buildPlanSectionPatchesFromStore,
  chunkSectionName,
} from "@/lib/agent/plan-section-patches";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { placeGeneratedAudioPreview } from "@/lib/music/generated-audio-preview";
import { isGeneratedAudioPreviewStaleError } from "@/lib/music/generated-audio-preview-stale";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import {
  preflightCompositionPlanGeneration,
} from "@/lib/music/composition-plan-preflight";
import type { CompactAlignmentSummary } from "@composer/song/audio-clip-alignment";
import type { BarRange, TrackId } from "@composer/song";
import type { CompositionPlan } from "@composer/song/composition-plan";
import type { ImportedAudioFile } from "../../../shared/ipc";
import {
  invokeMusicGenerate,
  isMusicCancelledError,
} from "@/lib/music/music-ipc";
export interface CompositionPlanGenerationInput {
  compositionPlan: CompositionPlan;
  startBar?: number;
  trackId?: TrackId;
  syncSections?: boolean;
  audioTarget?: AudioGenerationTarget | null;
  requestId?: string;
}

export interface CompositionPlanGenerationSuccess {
  status: "preview-created";
  trackName: string;
  barRange: BarRange;
  alignment: CompactAlignmentSummary;
  takes: ReadonlyArray<{ name: string; description?: string }>;
  sectionsAdded: string[];
  sectionsSkipped?: Array<{ name: string; reason: string }>;
}

export interface CompositionPlanGenerationFailure {
  status: "music-provider-error";
  message: string;
  requestId?: string;
  compositionPlanSuggestion?: CompositionPlan;
  compositionPlanSuggestionUnusable?: boolean;
}

export interface CompositionPlanGenerationCancelled {
  status: "cancelled";
  reason: string;
}

export interface CompositionPlanGenerationPreflightFailure {
  status: "preflight-failed";
  reason: string;
}

export type CompositionPlanGenerationResult =
  | CompositionPlanGenerationSuccess
  | CompositionPlanGenerationFailure
  | CompositionPlanGenerationCancelled
  | CompositionPlanGenerationPreflightFailure;

function clipNameFromPrompt(prompt: string): string {
  const normalized = prompt.trim().replace(/\s+/g, " ");
  if (normalized.length <= 44) return normalized;
  return `${normalized.slice(0, 43).trimEnd()}…`;
}

async function cleanupStagedAsset(
  assetPath: string,
  projectGeneration: number,
): Promise<void> {
  await window.composer.files
    .deleteStagedAsset(assetPath, { projectGeneration })
    .catch(() => {
      // Best-effort cleanup.
    });
}

function resolveStartBar(
  deps: ChatToolDeps,
  input: CompositionPlanGenerationInput,
): number {
  if (input.startBar != null) {
    return input.startBar;
  }
  if (input.audioTarget) {
    return input.audioTarget.barRange.startBar;
  }
  return deps.getStore().committed.selection.barRange?.startBar ?? 0;
}

function resolveTrackId(
  deps: ChatToolDeps,
  input: CompositionPlanGenerationInput,
): string | undefined {
  if (input.trackId) {
    return input.trackId;
  }
  return input.audioTarget?.trackId;
}

export async function generateAudioPreviewFromCompositionPlan(
  input: CompositionPlanGenerationInput,
  deps: ChatToolDeps,
): Promise<CompositionPlanGenerationResult> {
  const store = deps.getStore();
  const project = store.committed;
  const startBar = resolveStartBar(deps, input);
  const preflight = preflightCompositionPlanGeneration({
    project,
    compositionPlan: input.compositionPlan,
    startBar,
    trackId: resolveTrackId(deps, input),
    audioTarget: input.audioTarget,
  });
  if (!preflight.ok) {
    return { status: "preflight-failed", reason: preflight.reason };
  }

  const { barRange, totalMs, msPerBar, generationChunks } = preflight;
  const generationAtStart = deps.getProjectGeneration();

  let imported: ImportedAudioFile;
  try {
    imported = await invokeMusicGenerate(
      {
        compositionPlan: input.compositionPlan,
        projectGeneration: generationAtStart,
      },
      { requestId: input.requestId },
    );
  } catch (error) {
    if (isMusicCancelledError(error)) {
      return {
        status: "cancelled",
        reason: "Music generation was stopped.",
      };
    }
    if (error instanceof MusicGenerationError) {
      return {
        status: "music-provider-error",
        message: error.message,
        requestId: error.requestId,
        compositionPlanSuggestion: error.compositionPlanSuggestion,
        compositionPlanSuggestionUnusable: error.compositionPlanSuggestionUnusable,
      };
    }
    throw error;
  }

  if (deps.getProjectGeneration() !== generationAtStart) {
    await cleanupStagedAsset(imported.assetPath, generationAtStart);
    return {
      status: "cancelled",
      reason: "The project changed while generation was in progress.",
    };
  }

  const freshStore = deps.getStore();
  const sectionPlan = buildPlanSectionPatchesFromStore(
    freshStore,
    generationChunks,
    startBar,
    msPerBar,
    input.syncSections ?? true,
    barRange.endBar,
  );

  const planSummaryParts: string[] = [];
  for (let index = 0; index < generationChunks.length; index += 1) {
    planSummaryParts.push(chunkSectionName(generationChunks[index]!, index));
  }
  const planSummary = planSummaryParts.join(" · ");

  try {
    const preview = await placeGeneratedAudioPreview(
      {
        imported,
        clipName: clipNameFromPrompt(planSummary || "Composition"),
        userPrompt: `Composition plan: ${planSummary}`,
        compositionPlan: input.compositionPlan,
        musicLengthMs: totalMs,
        barRange,
        growProject: !input.audioTarget,
        trackId: resolveTrackId(deps, input),
        description: "ElevenLabs Music v2 composition",
        commitOnlyPatches: sectionPlan.patches,
      },
      deps,
    );

    return {
      status: "preview-created",
      trackName: preview.trackName,
      barRange,
      alignment: preview.alignment,
      takes: preview.takes,
      sectionsAdded: sectionPlan.accepted,
      sectionsSkipped:
        sectionPlan.skipped.length > 0 ? sectionPlan.skipped : undefined,
    };
  } catch (error) {
    await cleanupStagedAsset(imported.assetPath, generationAtStart);
    if (isGeneratedAudioPreviewStaleError(error)) {
      return {
        status: "cancelled",
        reason: "The project changed while generation was in progress.",
      };
    }
    throw error;
  }
}
