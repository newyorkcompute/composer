import { MusicGenerationError } from "@composer/ai-music/errors";
import { LYRIA_SONG_MIN_MS } from "@composer/ai-music/lyria-limits";
import {
  barBeats,
  parseTimeSignature,
  timeSignatureLabel,
} from "@composer/song/time-signature";
import {
  isAgentToolName,
  type AgentToolCallName,
  type EditNotesOp,
} from "../../../shared/agent-tools";
import { buildMidiExcerptResult } from "@/lib/agent/midi-excerpt";
import { runWriteMidi, type WriteMidiInput } from "@/lib/agent/chat-tools-write-midi";
import { buildProjectOverview } from "@/lib/agent/project-overview";
import { buildScopeFingerprint } from "@composer/desktop/shared/scope-fingerprint";
import { buildQueryFingerprint } from "@composer/desktop/shared/query-fingerprint";
import { findMidiClipById, findTrack } from "@composer/song";
import { loadAudioDurationBeats } from "@/lib/editor/drop-import-audio";
import {
  buildElevenLabsMusicPrompt,
  resolveMusicGenerationTimingForRange,
  resolveSongBarRange,
  buildSongPrompt,
  DEFAULT_MUSIC_BAR_COUNT,
} from "@/lib/music/elevenlabs-generation";
import { cutReferenceUpload } from "@/lib/music/cut-reference-upload";
import {
  madeWith,
  MUSIC_PROVIDER_CAPABILITIES,
  musicPrice,
} from "@composer/desktop/shared/music-provider";
import type { CompositionPlan } from "@composer/song/composition-plan";
import {
  invokeMusicGenerate,
  invokeMusicGenerateWithReference,
  invokeMusicInpaint,
  invokeMusicPlan,
  isMusicCancelledError,
} from "@/lib/music/music-ipc";
import {
  resolveTakeClip,
  UNLIKE_ITS_FILE_ERROR,
  takeBarRange,
  TakeClipChangedError,
} from "@/lib/music/add-generated-take";
import {
  placeGeneratedAudioTake,
  placeTake,
  runSwitchTake,
} from "@/lib/agent/chat-tools-takes";
import { invokeMusicSeparateStems } from "@/lib/music/stem-separation-ipc";
import { mapInpaintSelectionToSourceRangeMs } from "@composer/desktop/shared/music-inpaint-range";
import { mapReferenceConditioningSelectionToSourceRangeMs } from "@composer/desktop/shared/music-reference-conditioning-range";
import { buildInpaintTake } from "@/lib/music/audio-inpaint-preview";
import { buildAudioReferenceConditioningPreviewResult } from "@/lib/music/audio-reference-conditioning-preview";
import {
  resolveReferenceConditioningBarRange,
  resolveReferenceConditioningClipId,
} from "@/lib/music/reference-conditioning-target-resolution";
import {
  resolveReferenceConditioningOutputDurationMs,
  validateReferenceConditioningOutputBarRange,
} from "@composer/desktop/shared/music-reference-conditioning-output";
import { generateAudioPreviewFromCompositionPlan } from "@/lib/music/composition-plan-generation";
import { buildAudioStemSeparationPreviewResult } from "@/lib/music/audio-stem-separation-preview";
import {
  computeRequiredStemCoverageBeats,
  validateStemSeparationDurations,
} from "@/lib/music/stem-separation-duration";
import { sourceDurationSecondsToBeats } from "@/lib/editor/audio-clip-edit";
import { resolveStemSeparationClipId } from "@/lib/music/audio-stem-separation-target";
import {
  captureInpaintSourceSnapshot,
  findAudioClipById,
  inpaintSourceSnapshotMatches,
} from "@/lib/music/inpaint-source-stale";
import { runExtendAudioClip } from "@/lib/agent/chat-tools-extend";
import { importSplicedInpaint } from "@/lib/music/import-spliced-inpaint";
import { toInpaintClipContext } from "@/lib/music/inpaint-selection";
import { mergeIntoPreview } from "@composer/song/preview-transaction";
import {
  createEmptyAudioTrack,
  createEmptyMidiTrack,
  createSectionId,
  type BarRange,
  type PreviewTake,
  type Project,
  type ProjectPatch,
  type ProjectStore,
  type TrackId,
  type AudioClip,
  type StoreAction,
  soundsUnlikeItsFile,
  resolveProject,
  sourceDurationForAudioClip,
} from "@composer/song";
import {
  buildClipDeletePatches,
  buildRepeatClipPatches,
  buildRenameClipPatches,
  buildSplitClipsPatches,
  buildTrimClipPatches,
  buildMoveClipsToTrackPatches,
  resolveTrackIdOrDefault,
  destinationTracksFromProject,
  buildMoveClipsPatches,
  resolveClipGroupItems,
} from "@/lib/agent/chat-tools-clip-edit";
import { buildEditNotesResult } from "@/lib/agent/chat-tools-note-edit";
import {
  LayerProjectChangedError,
  runAddLayer,
} from "@/lib/agent/chat-tools-add-layer";
import { runAutomateTracks } from "@/lib/agent/chat-tools-automation";
import { runMixTracks } from "@/lib/agent/chat-tools-mix";
import {
  muteAction,
  runAddSharedEffect,
  runGroupTracks,
  runRemoveGroupOrEffect,
} from "@/lib/agent/chat-tools-mix-routing";
import { findMixChannel } from "@/lib/agent/mix-channel";
import { runAnalyzeAudioTool } from "@/lib/agent/chat-tools-analyze-audio";
import { runListenToAudio } from "@/lib/agent/chat-tools-listen";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import {
  registerPendingPreviewAsset,
} from "@/lib/music/pending-preview-assets";
import { placeGeneratedAudioPreview } from "@/lib/music/generated-audio-preview";
import { isGeneratedAudioPreviewStaleError } from "@/lib/music/generated-audio-preview-stale";

export { resolveClipGroupItems } from "@/lib/agent/chat-tools-clip-edit";

/**
 * Renderer-side execution of the chat agent's client tools. Every tool call
 * emitted by the main-process model loop lands here and runs against the
 * project store; the JSON result is sent back so the loop can continue.
 */

export type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
export {
  clearPendingPreviewAssets,
  takePendingPreviewAssetsForGeneration as takePendingPreviewAssets,
  registerPendingPreviewAsset,
} from "@/lib/music/pending-preview-assets";

type ToolResult = Record<string, unknown>;

const PREVIEW_NOTE =
  "Created a non-destructive preview. The user must click Apply to keep it or Reject to discard it.";

const AUDIO_NOTE =
  "Standalone audio goes straight onto the timeline with Undo. If combined with other preview edits, review and apply or reject them together.";

const MUSIC_CANCELLED_RESULT: ToolResult = {
  status: "cancelled",
  reason: "Music generation was stopped.",
};

const REFERENCE_CONDITIONING_SOURCE_STALE_RESULT: ToolResult = {
  status: "cancelled",
  reason: "The source clip or tempo changed while reference conditioning was in progress.",
};

const REFERENCE_CONDITIONING_GENERATION_STALE_RESULT: ToolResult = {
  status: "cancelled",
  reason: "The project changed while reference conditioning was in progress.",
};

const STEM_SEPARATION_SOURCE_STALE_RESULT: ToolResult = {
  status: "cancelled",
  reason: "The project changed while stem separation was in progress.",
};

const STEM_SEPARATION_GENERATION_STALE_RESULT: ToolResult = {
  status: "cancelled",
  reason: "The project changed while stem separation was in progress.",
};

const STEM_PREVIEW_NOTE =
  "Created a non-destructive preview. Apply keeps the original clip on its track (muted) and adds one track per stem; one Undo restores the original unmuted state. Reject discards the stems.";

function musicProviderFailureResult(error: MusicGenerationError): ToolResult {
  return {
    status: "music-provider-error",
    message: error.message,
    requestId: error.requestId,
    promptSuggestion: error.promptSuggestion,
    compositionPlanSuggestion: error.compositionPlanSuggestion,
    retryAfterMs: error.retryAfterMs,
    compositionPlanSuggestionUnusable: error.compositionPlanSuggestionUnusable,
  };
}

function resolveBarRange(
  store: ProjectStore,
  input: { barRange?: BarRange },
): BarRange {
  return (
    input.barRange ??
    store.committed.selection.barRange ?? {
      startBar: 0,
      endBar: Math.min(DEFAULT_MUSIC_BAR_COUNT, store.committed.lengthBars),
    }
  );
}

function describePatchTargets(
  store: ProjectStore,
  patches: readonly ProjectPatch[],
): string[] {
  const names = new Set<string>();
  const tracksById = new Map(
    store.committed.tracks.map((track) => [track.id, track]),
  );
  for (const patch of patches) {
    if ("trackId" in patch) {
      const track = tracksById.get(patch.trackId);
      if (track) names.add(track.name);
    }
    if (patch.type === "addMidiTrack" || patch.type === "addAudioTrack") {
      names.add(`${patch.track.name} (new track)`);
    }
  }
  return [...names];
}

function runEditNotesTool(
  input: {
    clipId?: string;
    trackId?: string;
    barRange?: BarRange;
    noteIds?: string[];
    pitchMin?: number;
    pitchMax?: number;
    ops?: EditNotesOp[];
  },
  deps: ChatToolDeps,
): ToolResult {
  const store = deps.getStore();
  const result = buildEditNotesResult({
    store,
    clipId: input.clipId,
    trackId: input.trackId,
    barRange: input.barRange,
    noteIds: input.noteIds,
    pitchMin: input.pitchMin,
    pitchMax: input.pitchMax,
    ops: input.ops ?? [],
  });
  if (!result.ok) {
    return { ok: false, error: result.error };
  }

  const take: PreviewTake = {
    id: `take-edit-notes-${result.clipId}`,
    name: "Note edits",
    description: result.summary,
    patches: result.patches,
  };
  const transaction = mergeIntoPreview(store, {
    takes: [take],
    activeTakeId: take.id,
  });
  deps.dispatch({ type: "START_PREVIEW", transaction });
  return {
    status: "preview-created",
    tool: "editNotes",
    clipId: result.clipId,
    editedNoteCount: result.editedNoteCount,
    barRange: result.barRange,
    takes: transaction.takes.map((previewTake) => ({
      name: previewTake.name,
      description: previewTake.description,
    })),
    targetTracks: describePatchTargets(store, result.patches),
    note: PREVIEW_NOTE,
  };
}

async function cleanupStagedAsset(
  assetPath: string,
  projectGeneration: number,
): Promise<void> {
  try {
    await window.composer.files.deleteStagedAsset(assetPath, {
      projectGeneration,
    });
  } catch {
    // Best-effort cleanup of abandoned generations.
  }
}

async function runGenerateAudio(
  input: {
    prompt: string;
    barRange?: BarRange;
    trackId?: string;
    vocals?: boolean;
    lyrics?: string;
    songLengthSeconds?: number;
    newTakeOfClipId?: string;
  },
  deps: ChatToolDeps,
): Promise<ToolResult> {
  const generationAtStart = deps.getProjectGeneration();
  const { activeProviderId } = await window.composer.settings.getMusicProvider();
  if (deps.getProjectGeneration() !== generationAtStart) {
    return MUSIC_CANCELLED_RESULT;
  }
  const { lyrics } = input;
  const instrumental = !input.vocals && !lyrics;
  const { promptPathMaxMs } =
    MUSIC_PROVIDER_CAPABILITIES[activeProviderId].duration;
  const { songLengthSeconds } = input;
  if (songLengthSeconds && songLengthSeconds * 1000 > promptPathMaxMs) {
    return {
      ok: false,
      error: `The active music provider can generate up to ${promptPathMaxMs / 1000} seconds from a prompt. Use draftCompositionPlan for a longer song.`,
    };
  }

  const store = deps.getStore();
  const project = store.committed;
  let takeSource: AudioClip | undefined;
  if (input.newTakeOfClipId) {
    // Includes a clip made earlier in the same turn, which is still a preview.
    const takeClip = resolveTakeClip(resolveProject(store), input.newTakeOfClipId);
    if ("error" in takeClip) return { ok: false, error: takeClip.error };
    takeSource = takeClip.clip;
  }
  const takeRange = takeSource && takeBarRange(takeSource, project);
  if (takeSource && takeRange) {
    const beatsPerBar = barBeats(project.timeSignature);
    const neededBeats =
      takeSource.startBeat -
      takeRange.startBar * beatsPerBar +
      sourceDurationForAudioClip(takeSource);
    if (Math.floor((neededBeats * 60_000) / project.tempo) > promptPathMaxMs) {
      return {
        ok: false,
        error: `That clip is longer than the ${promptPathMaxMs / 1000} seconds the active music provider can generate, so a new take would end in silence. Nothing was generated. Offer to change some of its bars with inpaintAudioSelection instead.`,
      };
    }
  }
  let barRange =
    takeRange ??
    (songLengthSeconds
      ? resolveSongBarRange(
          project,
          (input.barRange ?? project.selection.barRange)?.startBar ?? 0,
          songLengthSeconds,
        )
      : resolveBarRange(store, input));
  let timing = resolveMusicGenerationTimingForRange(
    project,
    barRange,
    promptPathMaxMs,
  );
  const wasShortenedToProviderLimit =
    timing.requestedLengthMs > promptPathMaxMs;
  if (!takeSource && wasShortenedToProviderLimit) {
    barRange = resolveSongBarRange(
      project,
      barRange.startBar,
      promptPathMaxMs / 1000,
    );
    timing = resolveMusicGenerationTimingForRange(
      project,
      barRange,
      promptPathMaxMs,
    );
  }
  // Lyria writes about 45 seconds or more, and a short part is cut out of that.
  const promptBarCount = activeProviderId === "lyria"
    ? Math.max(
        timing.barCount,
        Math.ceil((timing.barCount * LYRIA_SONG_MIN_MS) / timing.requestedLengthMs),
      )
    : timing.barCount;
  const enrichedPrompt = songLengthSeconds
    ? buildSongPrompt(input.prompt, project, timing.barCount, instrumental)
    : buildElevenLabsMusicPrompt(
        input.prompt,
        project,
        promptBarCount,
        instrumental,
      );

  let imported;
  try {
    imported = await invokeMusicGenerate({
      prompt: enrichedPrompt,
      musicLengthMs: timing.musicLengthMs,
      forceInstrumental: instrumental,
      lyrics,
      projectGeneration: generationAtStart,
    });
  } catch (error) {
    if (isMusicCancelledError(error)) {
      return MUSIC_CANCELLED_RESULT;
    }
    if (error instanceof MusicGenerationError) {
      return musicProviderFailureResult(error);
    }
    throw error;
  }

  if (deps.getProjectGeneration() !== generationAtStart) {
    await cleanupStagedAsset(imported.assetPath, generationAtStart);
    return MUSIC_CANCELLED_RESULT;
  }

  const service = madeWith(activeProviderId, { lengthMs: timing.musicLengthMs });
  try {
    if (takeSource) {
      const placed = await placeGeneratedAudioTake(
        {
          source: takeSource,
          imported,
          prompt: input.prompt,
          providerPrompt: enrichedPrompt,
          musicLengthMs: timing.musicLengthMs,
          barRange,
          fullSong: songLengthSeconds != null,
          projectGeneration: generationAtStart,
        },
        deps,
      );
      return { ...placed, madeWith: service };
    }
    const targetDurationBeats =
      (barRange.endBar - barRange.startBar) *
      barBeats(project.timeSignature);
    const preview = await placeGeneratedAudioPreview(
      {
        imported,
        clipName: clipNameFromPrompt(input.prompt),
        userPrompt: input.prompt.trim(),
        providerPrompt: enrichedPrompt,
        musicLengthMs: timing.musicLengthMs,
        barRange,
        maxDurationBeats: targetDurationBeats,
        trackId: input.trackId,
        fullSong: songLengthSeconds != null,
        description: songLengthSeconds ? "Generated song" : "Generated audio",
      },
      deps,
    );
    // A full song keeps the length it was written with, so report what was placed.
    // The tempo may have changed meanwhile.
    const songBeats = songLengthSeconds ? preview.clip.durationBeats : null;
    const placedProject = deps.getStore().committed;
    return {
      status: "audio-generated",
      tool: "generateAudio",
      madeWith: service,
      seconds: Math.round(
        songBeats === null
          ? timing.musicLengthMs / 1000
          : (songBeats * 60) / placedProject.tempo,
      ),
      wasShortenedToProviderLimit,
      barRange:
        songBeats === null
          ? barRange
          : {
              startBar: barRange.startBar,
              endBar:
                barRange.startBar +
                Math.ceil(
                  songBeats / barBeats(placedProject.timeSignature),
                ),
            },
      targetTrack: preview.trackName,
      alignment: preview.alignment,
      takes: preview.takes,
      note: AUDIO_NOTE,
    };
  } catch (error) {
    await cleanupStagedAsset(imported.assetPath, generationAtStart);
    if (isGeneratedAudioPreviewStaleError(error)) {
      return MUSIC_CANCELLED_RESULT;
    }
    if (error instanceof TakeClipChangedError) {
      return { ok: false, error: error.message };
    }
    throw error;
  }
}

interface PlanChunkInput {
  text: string;
  durationMs: number;
  positiveStyles: string[];
  negativeStyles?: string[];
  contextAdherence?: "low" | "medium" | "high";
}

async function runDraftCompositionPlan(
  input: { prompt: string; lengthBars?: number },
  deps: ChatToolDeps,
): Promise<ToolResult> {
  const store = deps.getStore();
  const project = store.committed;
  const selection = project.selection.barRange;
  const lengthBars =
    input.lengthBars ??
    (selection ? selection.endBar - selection.startBar : 32);
  const beats = lengthBars * barBeats(project.timeSignature);
  const musicLengthMs = Math.min(
    600_000,
    Math.max(3_000, Math.round((beats * 60_000) / project.tempo)),
  );

  let plan;
  try {
    plan = await invokeMusicPlan({
      prompt: input.prompt,
      musicLengthMs,
      projectGeneration: deps.getProjectGeneration(),
    });
  } catch (error) {
    if (isMusicCancelledError(error)) {
      return MUSIC_CANCELLED_RESULT;
    }
    if (error instanceof MusicGenerationError) {
      return musicProviderFailureResult(error);
    }
    throw error;
  }

  return {
    plan,
    requestedLengthBars: lengthBars,
    requestedLengthMs: musicLengthMs,
    price: musicPrice("elevenlabs", { lengthMs: musicLengthMs }),
    note: "Draft plan only — nothing was generated. Review and edit the chunks (styles, lyrics, durations), summarize the structure and the price for the user, and call generateAudioFromPlan when they are happy.",
  };
}

async function runInpaintAudioSelection(
  input: {
    clipId?: string;
    barRange?: BarRange;
    prompt: string;
    positiveStyles?: string[];
    negativeStyles?: string[];
    contextAdherence?: "low" | "medium" | "high";
    confirmUploadCost?: boolean;
  },
  deps: ChatToolDeps,
): Promise<ToolResult> {
  const store = deps.getStore();
  const project = store.committed;
  const barRange = resolveBarRange(store, input);

  const clipId =
    input.clipId ??
    (project.selection.clipIds.length === 1
      ? project.selection.clipIds[0]
      : undefined);
  if (!clipId) {
    return {
      ok: false,
      error:
        "Select exactly one audio clip to inpaint, or pass clipId explicitly.",
    };
  }

  const takeClip = resolveTakeClip(project, clipId);
  if ("error" in takeClip) return { ok: false, error: takeClip.error };
  const sourceClip = takeClip.clip;

  const mapped = mapInpaintSelectionToSourceRangeMs(
    toInpaintClipContext(sourceClip),
    {
      tempoBpm: project.tempo,
      beatsPerBar: barBeats(project.timeSignature),
      barRange,
    },
  );
  if (!mapped.ok) {
    return { ok: false, error: mapped.message, code: mapped.code };
  }

  const generationAtStart = deps.getProjectGeneration();
  let imported;
  try {
    imported = await invokeMusicInpaint({
      assetPath: sourceClip.assetPath,
      providerSongId: sourceClip.generationMetadata?.providerSongId,
      sourceModelId: sourceClip.generationMetadata?.modelId,
      sourceLyrics:
        sourceClip.generationMetadata?.provider === "lyria"
          ? sourceClip.generationMetadata.lyrics
          : undefined,
      sourceWindowMs: mapped.range.sourceWindowMs,
      replaceRangeMs: mapped.range.replaceRangeMs,
      replacement: {
        text: input.prompt,
        positiveStyles: input.positiveStyles ?? [],
        negativeStyles: input.negativeStyles ?? [],
        ...(input.contextAdherence
          ? { contextAdherence: input.contextAdherence }
          : {}),
      },
      confirmUploadCost: input.confirmUploadCost ?? false,
      projectGeneration: generationAtStart,
    });
    if (
      !("requiresUploadConfirmation" in imported) &&
      imported.generationSuccess?.provider === "lyria" &&
      deps.getProjectGeneration() === generationAtStart
    ) {
      imported = await importSplicedInpaint({
        sourceAssetPath: sourceClip.assetPath,
        edited: {
          ...imported,
          generationSuccess: imported.generationSuccess,
        },
        replaceRangeMs: mapped.range.replaceRangeMs,
        projectGeneration: generationAtStart,
      });
    }
  } catch (error) {
    if (
      isMusicCancelledError(error) ||
      deps.getProjectGeneration() !== generationAtStart
    ) {
      return MUSIC_CANCELLED_RESULT;
    }
    if (error instanceof MusicGenerationError) {
      return musicProviderFailureResult(error);
    }
    throw error;
  }

  if ("requiresUploadConfirmation" in imported) {
    return {
      status: "confirmation-required",
      requiresUpload: true,
      message: imported.message,
      note:
        "Ask the user to confirm the upload cost, then call inpaintAudioSelection again with confirmUploadCost:true.",
    };
  }

  if (deps.getProjectGeneration() !== generationAtStart) {
    await cleanupStagedAsset(imported.assetPath, generationAtStart);
    return MUSIC_CANCELLED_RESULT;
  }

  const submittedPlan = imported.generationSuccess?.submittedCompositionPlan;
  const isLyria = imported.generationSuccess?.provider === "lyria";
  if (!isLyria && !submittedPlan) {
    await cleanupStagedAsset(imported.assetPath, generationAtStart);
    return {
      ok: false,
      error: "Inpainted audio is missing the submitted composition plan.",
    };
  }

  const sourceProviderSongId =
    imported.generationSuccess?.sourceProviderSongId ??
    sourceClip.generationMetadata?.providerSongId ??
    // Only ElevenLabs reports the uploaded source under the result's own ID.
    (isLyria ? undefined : imported.generationSuccess?.providerSongId);
  if (!isLyria && !sourceProviderSongId) {
    await cleanupStagedAsset(imported.assetPath, generationAtStart);
    return {
      ok: false,
      error: "Inpainted audio is missing the source provider song ID.",
    };
  }

  const { replaceRangeMs, sourceWindowMs } = mapped.range;
  try {
    return {
      madeWith: madeWith(isLyria ? "lyria" : "elevenlabs"),
      ...(await placeTake(
        {
          tool: "inpaintAudioSelection",
          source: sourceClip,
          take: buildInpaintTake({
            sourceClip,
            imported,
            userPrompt: input.prompt,
            barRange,
            sourceWindowMs,
            compositionPlan: submittedPlan,
            sourceProviderSongId,
          }),
          matchLoudness:
            replaceRangeMs.startMs <= sourceWindowMs.startMs &&
            replaceRangeMs.endMs >= sourceWindowMs.endMs,
          projectGeneration: generationAtStart,
        },
        deps,
      )),
      barRange,
      replaceRangeMs,
      sourceWindowMs,
    };
  } catch (error) {
    await cleanupStagedAsset(imported.assetPath, generationAtStart);
    if (isGeneratedAudioPreviewStaleError(error)) return MUSIC_CANCELLED_RESULT;
    if (error instanceof TakeClipChangedError) {
      return { ok: false, error: error.message };
    }
    throw error;
  }
}

function validateExplicitReferenceConditioningTargetTrack(
  project: Project,
  trackId: TrackId | undefined,
): ToolResult | null {
  if (!trackId) {
    return null;
  }

  const track = project.tracks.find((candidate) => candidate.id === trackId);
  if (!track) {
    return {
      ok: false,
      error:
        "The requested target track is no longer available. Omit trackId to create a new audio track.",
      code: "invalid-target-track",
    };
  }

  if (track.kind !== "audio") {
    return {
      ok: false,
      error:
        "Reference-conditioned output must be placed on an audio track. Omit trackId to create a new audio track.",
      code: "invalid-target-track",
    };
  }

  return null;
}

async function runGenerateAudioWithReference(
  input: {
    clipId?: string;
    barRange?: BarRange;
    outputBarRange?: BarRange;
    trackId?: string;
    prompt: string;
    positiveStyles?: string[];
    negativeStyles?: string[];
    contextAdherence?: "low" | "medium" | "high";
    conditionStrength?: "low" | "medium" | "high" | "xhigh";
    vocals?: boolean;
    confirmUploadCost?: boolean;
  },
  deps: ChatToolDeps,
): Promise<ToolResult> {
  const store = deps.getStore();
  const project = store.committed;
  const boundReferenceTarget = deps.getAudioReferenceConditioningTarget?.() ?? null;

  const referenceClipId = resolveReferenceConditioningClipId({
    explicitClipId: input.clipId,
    boundTarget: boundReferenceTarget,
    selectedClipIds: project.selection.clipIds,
  });
  if (!referenceClipId) {
    return {
      ok: false,
      error:
        "Select exactly one source audio clip for reference conditioning, attach a reference target, or pass clipId explicitly.",
    };
  }

  const sourceClip = findAudioClipById(project, referenceClipId);
  if (!sourceClip) {
    return { ok: false, error: "The source audio clip is no longer available." };
  }
  if (soundsUnlikeItsFile(sourceClip)) {
    return { ok: false, error: UNLIKE_ITS_FILE_ERROR };
  }

  const referenceBarRange = resolveReferenceConditioningBarRange({
    explicitBarRange: input.barRange,
    boundTarget: boundReferenceTarget,
    referenceClipId,
    selectionBarRange: project.selection.barRange,
    fallbackBarRange: resolveBarRange(store, input),
  });

  const outputBarRange = input.outputBarRange ?? referenceBarRange;
  const outputPlacement = validateReferenceConditioningOutputBarRange({
    barRange: outputBarRange,
    projectLengthBars: project.lengthBars,
  });
  if (!outputPlacement.ok) {
    return {
      ok: false,
      error: outputPlacement.message,
      code: outputPlacement.code,
    };
  }

  const outputDuration = resolveReferenceConditioningOutputDurationMs({
    tempoBpm: project.tempo,
    beatsPerBar: barBeats(project.timeSignature),
    barRange: outputBarRange,
  });
  if (!outputDuration.ok) {
    return {
      ok: false,
      error: outputDuration.message,
      code: outputDuration.code,
    };
  }
  const outputDurationMs = outputDuration.durationMs;

  const targetTrackError = validateExplicitReferenceConditioningTargetTrack(
    project,
    input.trackId,
  );
  if (targetTrackError) {
    return targetTrackError;
  }

  const sourceSnapshot = captureInpaintSourceSnapshot(sourceClip, project);
  const mapped = mapReferenceConditioningSelectionToSourceRangeMs(
    toInpaintClipContext(sourceClip),
    {
      tempoBpm: project.tempo,
      beatsPerBar: barBeats(project.timeSignature),
      barRange: referenceBarRange,
    },
  );
  if (!mapped.ok) {
    return { ok: false, error: mapped.message, code: mapped.code };
  }

  const conditionStrength = input.conditionStrength ?? "medium";
  const generationAtStart = deps.getProjectGeneration();
  let imported;
  const { referenceRangeMs } = mapped.range;
  const prepareUpload = async () => {
    const { activeProviderId } =
      await window.composer.settings.getMusicProvider();
    return activeProviderId === "lyria"
      ? cutReferenceUpload(sourceClip.assetPath, referenceRangeMs)
      : undefined;
  };
  try {
    imported = await invokeMusicGenerateWithReference(
      {
        assetPath: sourceClip.assetPath,
        providerSongId: sourceClip.generationMetadata?.providerSongId,
        sourceModelId: sourceClip.generationMetadata?.modelId,
        referenceRangeMs,
        outputDurationMs,
        generation: {
          text: input.prompt,
          positiveStyles: input.positiveStyles ?? [],
          negativeStyles: input.negativeStyles ?? [],
          ...(input.contextAdherence
            ? { contextAdherence: input.contextAdherence }
            : {}),
        },
        conditionStrength,
        forceInstrumental: !input.vocals,
        confirmUploadCost: input.confirmUploadCost ?? false,
        projectGeneration: generationAtStart,
      },
      input.confirmUploadCost ? prepareUpload : undefined,
    );
  } catch (error) {
    if (
      isMusicCancelledError(error) ||
      deps.getProjectGeneration() !== generationAtStart
    ) {
      return MUSIC_CANCELLED_RESULT;
    }
    if (error instanceof MusicGenerationError) {
      return musicProviderFailureResult(error);
    }
    throw error;
  }

  if ("requiresUploadConfirmation" in imported) {
    return {
      status: "confirmation-required",
      requiresUpload: true,
      message: imported.message,
      note:
        "Ask the user to confirm the upload cost (separate from generation), then call generateAudioWithReference again with confirmUploadCost:true.",
    };
  }

  if (deps.getProjectGeneration() !== generationAtStart) {
    await cleanupStagedAsset(imported.assetPath, generationAtStart);
    return REFERENCE_CONDITIONING_GENERATION_STALE_RESULT;
  }

  const freshStore = deps.getStore();
  const freshProject = freshStore.committed;
  const freshClip = findAudioClipById(freshProject, referenceClipId);
  if (
    !freshClip ||
    !inpaintSourceSnapshotMatches(sourceSnapshot, freshClip, freshProject)
  ) {
    await cleanupStagedAsset(imported.assetPath, generationAtStart);
    return REFERENCE_CONDITIONING_SOURCE_STALE_RESULT;
  }

  const submittedPlan = imported.generationSuccess?.submittedCompositionPlan;
  const isLyria = imported.generationSuccess?.provider === "lyria";
  if (!isLyria && !submittedPlan) {
    await cleanupStagedAsset(imported.assetPath, generationAtStart);
    return {
      ok: false,
      error: "Conditioned audio is missing the submitted composition plan.",
    };
  }

  const sourceProviderSongId =
    imported.generationSuccess?.sourceProviderSongId ??
    freshClip.generationMetadata?.providerSongId ??
    imported.generationSuccess?.providerSongId;
  if (!isLyria && !sourceProviderSongId) {
    await cleanupStagedAsset(imported.assetPath, generationAtStart);
    return {
      ok: false,
      error: "Conditioned audio is missing the source provider song ID.",
    };
  }

  try {
    const preview = buildAudioReferenceConditioningPreviewResult({
      project: freshProject,
      targetTrackId: input.trackId,
      outputBarRange,
      imported,
      userPrompt: input.prompt,
      outputDurationMs,
      compositionPlan: submittedPlan,
      sourceClip: freshClip,
      sourceProviderSongId,
      referenceRangeMs: mapped.range.referenceRangeMs,
      conditionStrength,
    });

    const take: PreviewTake = {
      id: `take-reference-${freshClip.id}`,
      name: preview.clip.name,
      description: `Reference-conditioned preview for bars ${outputBarRange.startBar + 1}–${outputBarRange.endBar}`,
      patches: preview.patches,
    };
    const transaction = mergeIntoPreview(freshStore, {
      autoApply: true,
      takes: [take],
      activeTakeId: take.id,
    });
    deps.dispatch({ type: "START_PREVIEW", transaction });
    registerPendingPreviewAsset(imported.assetPath, deps.getProjectGeneration());

    return {
      status: "audio-generated",
      tool: "generateAudioWithReference",
      madeWith: madeWith(isLyria ? "lyria" : "elevenlabs"),
      sourceClipId: freshClip.id,
      referenceBarRange,
      outputBarRange,
      referenceRangeMs: mapped.range.referenceRangeMs,
      conditionStrength,
      takes: transaction.takes.map((previewTake) => ({
        name: previewTake.name,
        description: previewTake.description,
      })),
      targetTracks: describePatchTargets(freshStore, preview.patches),
      note: AUDIO_NOTE,
    };
  } catch (error) {
    await cleanupStagedAsset(imported.assetPath, generationAtStart);
    throw error;
  }
}

async function runSeparateAudioStems(
  input: {
    clipId?: string;
    vocalsOnly?: boolean;
    confirmCost?: boolean;
  },
  deps: ChatToolDeps,
): Promise<ToolResult> {
  const store = deps.getStore();
  const project = store.committed;

  const boundStemTarget = deps.getAudioStemSeparationTarget?.() ?? null;
  const clipId = resolveStemSeparationClipId({
    explicitClipId: input.clipId,
    attachedTarget: boundStemTarget,
    selectedClipIds: project.selection.clipIds,
  });
  if (!clipId) {
    return {
      ok: false,
      error:
        "Select exactly one audio clip to separate, or pass clipId explicitly.",
    };
  }

  const sourceClip = findAudioClipById(project, clipId);
  if (!sourceClip) {
    return { ok: false, error: "The selected audio clip is no longer available." };
  }

  const sourceSnapshot = captureInpaintSourceSnapshot(sourceClip, project);
  const generationAtStart = deps.getProjectGeneration();
  let separation;
  try {
    separation = await invokeMusicSeparateStems({
      assetPath: sourceClip.assetPath,
      vocalsOnly: input.vocalsOnly,
      confirmCost: input.confirmCost ?? false,
      projectGeneration: generationAtStart,
    });
  } catch (error) {
    if (isMusicCancelledError(error)) {
      return MUSIC_CANCELLED_RESULT;
    }
    if (error instanceof MusicGenerationError) {
      return musicProviderFailureResult(error);
    }
    throw error;
  }

  if ("requiresCostConfirmation" in separation) {
    return {
      status: "confirmation-required",
      requiresPaidOperation: true,
      message: separation.message,
      note:
        "Ask the user to confirm the paid stem separation cost, then call separateAudioStems again with confirmCost:true.",
    };
  }

  const cleanupImportedStems = async () => {
    await Promise.all(
      separation.stems.map((stem) =>
        cleanupStagedAsset(stem.assetPath, generationAtStart),
      ),
    );
  };

  if (deps.getProjectGeneration() !== generationAtStart) {
    await cleanupImportedStems();
    return STEM_SEPARATION_GENERATION_STALE_RESULT;
  }

  const freshStore = deps.getStore();
  const freshProject = freshStore.committed;
  const freshClip = findAudioClipById(freshProject, clipId);
  if (
    !freshClip ||
    !inpaintSourceSnapshotMatches(sourceSnapshot, freshClip, freshProject)
  ) {
    await cleanupImportedStems();
    return STEM_SEPARATION_SOURCE_STALE_RESULT;
  }

  try {
    const requiredCoverageBeats = computeRequiredStemCoverageBeats(freshClip);
    let stemDurationBeats: number[];
    try {
      stemDurationBeats = await Promise.all(
        separation.stems.map(async (stem) => {
          const beats = await loadAudioDurationBeats(stem.url, freshProject.tempo);
          return sourceDurationSecondsToBeats(
            (beats * 60) / freshProject.tempo,
            freshProject.tempo,
            freshClip.alignment,
          );
        }),
      );
    } catch {
      throw new Error("Returned stems could not be decoded for duration validation.");
    }

    const durationValidation = validateStemSeparationDurations({
      requiredCoverageBeats,
      stemDurationBeats,
    });
    if (!durationValidation.ok) {
      throw new Error(durationValidation.message);
    }

    const preview = buildAudioStemSeparationPreviewResult({
      project: freshProject,
      sourceClip: freshClip,
      separation,
      clientRequestId: separation.clientRequestId,
    });

    const take: PreviewTake = {
      id: `take-stems-${freshClip.id}`,
      name: freshClip.name,
      description: `Stem preview for "${freshClip.name}" (original retained; muted on Apply)`,
      patches: preview.patches,
    };
    const transaction = mergeIntoPreview(freshStore, {
      takes: [take],
      activeTakeId: take.id,
    });
    deps.dispatch({ type: "START_PREVIEW", transaction });
    for (const assetPath of preview.stagedAssetPaths) {
      registerPendingPreviewAsset(assetPath, deps.getProjectGeneration());
    }

    return {
      status: "preview-created",
      tool: "separateAudioStems",
      madeWith: madeWith("elevenlabs"),
      clipId: freshClip.id,
      stemCount: separation.stems.length,
      stemLabels: separation.stems.map((stem) => stem.stemLabel),
      providerRequestId: separation.providerRequestId,
      takes: transaction.takes.map((previewTake) => ({
        name: previewTake.name,
        description: previewTake.description,
      })),
      targetTracks: describePatchTargets(freshStore, preview.patches),
      note: STEM_PREVIEW_NOTE,
    };
  } catch (error) {
    await cleanupImportedStems();
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Stem separation preview could not be created.",
    };
  }
}

async function runGenerateAudioFromPlan(
  input: {
    compositionPlan: { chunks: PlanChunkInput[] };
    startBar?: number;
    trackId?: string;
    syncSections?: boolean;
  },
  deps: ChatToolDeps,
): Promise<ToolResult> {
  const chunks = input.compositionPlan.chunks;
  const normalizedPlan: CompositionPlan = {
    chunks: chunks.map((chunk) => ({
      kind: "generation",
      ...chunk,
      negativeStyles: chunk.negativeStyles ?? [],
    })),
  };
  const startBar =
    input.startBar ?? deps.getStore().committed.selection.barRange?.startBar ?? 0;

  const result = await generateAudioPreviewFromCompositionPlan(
    {
      compositionPlan: normalizedPlan,
      startBar,
      trackId: input.trackId,
      syncSections: input.syncSections,
    },
    deps,
  );

  if (result.status === "preflight-failed") {
    return { ok: false, error: result.reason };
  }
  if (result.status === "cancelled") {
    return {
      status: "cancelled",
      reason: result.reason,
    };
  }
  if (result.status === "music-provider-error") {
    return {
      status: "music-provider-error",
      message: result.message,
      requestId: result.requestId,
      compositionPlanSuggestion: result.compositionPlanSuggestion,
      compositionPlanSuggestionUnusable: result.compositionPlanSuggestionUnusable,
    };
  }

  const totalMs = chunks.reduce((sum, chunk) => sum + chunk.durationMs, 0);
  return {
    status: "audio-generated",
    tool: "generateAudioFromPlan",
    madeWith: madeWith("elevenlabs", { lengthMs: totalMs }),
    seconds: Math.round(totalMs / 1000),
    barRange: result.barRange,
    targetTrack: result.trackName,
    alignment: result.alignment,
    takes: result.takes,
    sectionsAdded: result.sectionsAdded,
    sectionsSkipped: result.sectionsSkipped,
    note: AUDIO_NOTE,
  };
}

function clipNameFromPrompt(prompt: string): string {
  const normalized = prompt.trim().replace(/\s+/g, " ");
  if (normalized.length <= 44) return normalized;
  return `${normalized.slice(0, 43).trimEnd()}…`;
}

function projectOverview(deps: ChatToolDeps): ToolResult {
  const project = deps.getStore().committed;
  return { ...buildProjectOverview(project, deps.getStore().preview !== null) };
}

function runGetMidiNotes(
  deps: ChatToolDeps,
  input: { barRange?: BarRange; clipId?: string; trackId?: string },
): ToolResult {
  const store = deps.getStore();
  const project = store.committed;
  const barRange = resolveBarRange(store, input);
  const scopeFingerprint = buildScopeFingerprint({
    trackIds: project.selection.trackIds,
    clipIds: project.selection.clipIds,
    noteIds: project.selection.noteIds,
    barRange: project.selection.barRange,
  });

  if (input.trackId) {
    const track = findTrack(project, input.trackId);
    if (!track) {
      return {
        ok: false,
        error: `Track not found: ${input.trackId}. Call getProjectOverview for current track ids.`,
      };
    }
    if (track.kind !== "midi") {
      return {
        ok: false,
        error: `Track ${input.trackId} is ${track.kind}, not midi. getMidiNotes only reads MIDI tracks.`,
      };
    }
  }

  if (input.clipId) {
    const located = findMidiClipById(project, input.clipId);
    if (!located) {
      const audioLocated = project.tracks
        .flatMap((track) => track.clips.map((clip) => ({ track, clip })))
        .find(({ clip }) => clip.id === input.clipId);
      if (audioLocated && audioLocated.track.kind === "audio") {
        return {
          ok: false,
          error: `Clip ${input.clipId} is an audio clip. getMidiNotes only reads MIDI clips.`,
        };
      }
      return {
        ok: false,
        error: `MIDI clip not found: ${input.clipId}. Call getProjectOverview for current clip ids.`,
      };
    }
    if (input.trackId && located.trackId !== input.trackId) {
      return {
        ok: false,
        error: `Clip ${input.clipId} is on track ${located.trackId}, not ${input.trackId}.`,
      };
    }
  }

  const excerpt = buildMidiExcerptResult(project, barRange, {
    clipId: input.clipId,
    trackId: input.trackId,
  });

  return {
    barRange,
    scopeFingerprint,
    queryFingerprint: buildQueryFingerprint({
      barRange,
      clipId: input.clipId,
      trackId: input.trackId,
    }),
    tracks: excerpt.tracks,
    truncated: excerpt.notesTruncated || excerpt.tracksTruncated,
    tracksTruncated: excerpt.tracksTruncated,
    notesTruncated: excerpt.notesTruncated,
  };
}

export async function executeChatTool(
  toolName: string,
  rawInput: unknown,
  deps: ChatToolDeps,
): Promise<ToolResult> {
  if (!isAgentToolName(toolName)) {
    throw new Error(`Unknown tool: ${toolName}`);
  }
  const name: AgentToolCallName = toolName;
  const input = (rawInput ?? {}) as Record<string, unknown>;

  switch (name) {
    case "getProjectOverview":
      return projectOverview(deps);

    case "getMidiNotes":
      return runGetMidiNotes(deps, input as {
        barRange?: BarRange;
        clipId?: string;
        trackId?: string;
      });

    case "analyzeAudio":
      return await runAnalyzeAudioTool(
        input as Parameters<typeof runAnalyzeAudioTool>[0],
        deps,
      );

    case "editNotes":
      return runEditNotesTool(
        input as Parameters<typeof runEditNotesTool>[0],
        deps,
      );

    case "writeMidi": {
      const part = input as Omit<WriteMidiInput, "barRange"> & { barRange?: BarRange };
      return runWriteMidi(
        { ...part, barRange: resolveBarRange(deps.getStore(), part) },
        deps,
      );
    }

    case "generateAudio":
      return await runGenerateAudio(
        input as Parameters<typeof runGenerateAudio>[0],
        deps,
      );

    case "draftCompositionPlan":
      return await runDraftCompositionPlan(
        input as Parameters<typeof runDraftCompositionPlan>[0],
        deps,
      );

    case "generateAudioFromPlan":
      return await runGenerateAudioFromPlan(
        input as Parameters<typeof runGenerateAudioFromPlan>[0],
        deps,
      );

    case "inpaintAudioSelection":
      return await runInpaintAudioSelection(
        input as Parameters<typeof runInpaintAudioSelection>[0],
        deps,
      );

    case "extendAudioClip":
      try {
        return await runExtendAudioClip(
          input as Parameters<typeof runExtendAudioClip>[0],
          deps,
        );
      } catch (error) {
        if (
          isMusicCancelledError(error) ||
          isGeneratedAudioPreviewStaleError(error)
        ) {
          return MUSIC_CANCELLED_RESULT;
        }
        if (error instanceof MusicGenerationError) {
          return musicProviderFailureResult(error);
        }
        throw error;
      }

    case "generateAudioWithReference":
      return await runGenerateAudioWithReference(
        input as Parameters<typeof runGenerateAudioWithReference>[0],
        deps,
      );

    case "switchTake":
      return runSwitchTake(
        input as Parameters<typeof runSwitchTake>[0],
        deps,
      );
    case "listenToAudio":
      try {
        return await runListenToAudio(
          input as Parameters<typeof runListenToAudio>[0],
          deps,
        );
      } catch (error) {
        if (isMusicCancelledError(error)) {
          return { status: "cancelled", reason: "Listening was stopped." };
        }
        if (error instanceof MusicGenerationError) {
          return musicProviderFailureResult(error);
        }
        throw error;
      }

    case "addLayer":
      try {
        return await runAddLayer(
          input as Parameters<typeof runAddLayer>[0],
          deps,
        );
      } catch (error) {
        if (
          isMusicCancelledError(error) ||
          error instanceof LayerProjectChangedError
        ) {
          return MUSIC_CANCELLED_RESULT;
        }
        if (error instanceof MusicGenerationError) {
          return musicProviderFailureResult(error);
        }
        throw error;
      }

    case "separateAudioStems":
      return await runSeparateAudioStems(
        input as Parameters<typeof runSeparateAudioStems>[0],
        deps,
      );

    case "createTrack": {
      const { kind, name: trackName } = input as {
        kind: "midi" | "audio";
        name: string;
      };
      let track: { id: string; name: string };
      if (kind === "midi") {
        const midiTrack = createEmptyMidiTrack(trackName);
        deps.dispatch({ type: "ADD_MIDI_TRACK", track: midiTrack });
        track = midiTrack;
      } else {
        const audioTrack = createEmptyAudioTrack(trackName);
        deps.dispatch({ type: "ADD_AUDIO_TRACK", track: audioTrack });
        track = audioTrack;
      }
      return {
        ok: true,
        track: { id: track.id, name: track.name, kind },
        note: "Track created immediately (undoable).",
      };
    }

    case "addSection": {
      const { name: sectionName, startBar, endBar, color } = input as {
        name: string;
        startBar: number;
        endBar: number;
        color?: string;
      };
      const section = {
        id: createSectionId("sec"),
        name: sectionName,
        startBar,
        endBar,
        ...(color ? { color } : {}),
      };
      return changeSections(
        deps,
        { type: "ADD_SECTION", section },
        `Added section "${sectionName}".`,
      );
    }

    case "updateSection": {
      const { sectionId, ...rest } = input as {
        sectionId: string;
        name?: string;
        startBar?: number;
        endBar?: number;
      };
      return changeSections(
        deps,
        { type: "UPDATE_SECTION", sectionId, ...rest },
        "Updated section.",
      );
    }

    case "removeSection": {
      const { sectionId } = input as { sectionId: string };
      return changeSections(
        deps,
        { type: "REMOVE_SECTION", sectionId },
        "Removed section.",
      );
    }

    case "setTempo": {
      const { tempo } = input as { tempo: number };
      deps.dispatch({ type: "SET_TEMPO", tempo });
      return { ok: true, tempo: deps.getStore().committed.tempo };
    }

    case "setTimeSignature": {
      const { timeSignature } = input as { timeSignature: string };
      const parsed = parseTimeSignature(timeSignature);
      if (!parsed) return { ok: false, error: `"${timeSignature}" is not a time signature.` };
      deps.dispatch({ type: "SET_TIME_SIGNATURE", timeSignature: parsed });
      const { committed } = deps.getStore();
      return {
        ok: true,
        timeSignature: timeSignatureLabel(committed.timeSignature),
        lengthBars: committed.lengthBars,
      };
    }

    case "setKey": {
      const { key } = input as { key: never };
      deps.dispatch({ type: "SET_KEY", key });
      return { ok: true, key: deps.getStore().committed.key };
    }

    case "setScale": {
      const { scale } = input as { scale: never };
      deps.dispatch({ type: "SET_SCALE", scale });
      return { ok: true, scale: deps.getStore().committed.scale };
    }

    case "repeatClips": {
      const { clipIds, count } = input as {
        clipIds?: string[];
        count: number;
      };
      const store = deps.getStore();
      const project = store.committed;
      const items = resolveClipGroupItems(project, store, clipIds);
      const result = buildRepeatClipPatches({
        items,
        count,
        destinationTracks: destinationTracksFromProject(project),
        maxBeat:
          project.lengthBars * barBeats(project.timeSignature),
      });
      if (!result.ok) {
        return { ok: false, error: result.error };
      }
      deps.dispatch({ type: "COMMIT_PATCHES", patches: result.patches });
      return {
        ok: true,
        addedClipIds: result.newClipIds,
        note: `Repeated clip(s) to ${count} consecutive instance(s) (undoable).`,
      };
    }

    case "moveClips": {
      const { clipIds, deltaBars } = input as {
        clipIds?: string[];
        deltaBars: number;
      };
      const store = deps.getStore();
      const project = store.committed;
      const items = resolveClipGroupItems(project, store, clipIds);
      if (items.length === 0) {
        return {
          ok: false,
          error: "No clips to move (check clipIds or selection).",
        };
      }
      const deltaBeats = deltaBars * barBeats(project.timeSignature);
      const patches = buildMoveClipsPatches(items, deltaBeats, project);
      if (!patches || patches.length === 0) {
        return {
          ok: false,
          error: "Clips could not be moved (already at timeline bounds or zero delta).",
        };
      }
      deps.dispatch({ type: "COMMIT_PATCHES", patches });
      return {
        ok: true,
        deltaBars,
        deltaBeats,
        movedClipIds: items.map((item) => item.clip.id),
        note: "Moved clip(s) immediately (undoable).",
      };
    }

    case "deleteClips": {
      const { clipIds } = input as { clipIds?: string[] };
      const store = deps.getStore();
      const project = store.committed;
      const items = resolveClipGroupItems(project, store, clipIds);
      const editable = items.filter((item) => !item.clip.locked);
      const { patches, removedClipIds, skippedLockedClipIds } =
        buildClipDeletePatches(editable);
      if (patches.length === 0) {
        return {
          ok: false,
          error:
            items.length === 0
              ? "No clips to delete (check clipIds or selection)."
              : "No deletable clips (all selected clips are locked).",
          skippedLockedClipIds,
        };
      }
      deps.dispatch({ type: "COMMIT_PATCHES", patches });
      return {
        ok: true,
        removedClipIds,
        skippedLockedClipIds,
        note: "Deleted clip(s) immediately (undoable).",
      };
    }

    case "renameClip": {
      const { clipId, name } = input as { clipId: string; name: string };
      const store = deps.getStore();
      const project = store.committed;
      const items = resolveClipGroupItems(project, store, [clipId]);
      const item = items[0];
      if (!item) {
        return { ok: false, error: `Clip not found: ${clipId}` };
      }
      const patches = buildRenameClipPatches(item, name);
      deps.dispatch({ type: "COMMIT_PATCHES", patches });
      return {
        ok: true,
        clipId,
        name,
        note: "Renamed clip immediately (undoable).",
      };
    }

    case "splitClips": {
      const { clipIds, atBar, atBeat } = input as {
        clipIds?: string[];
        atBar?: number;
        atBeat?: number;
      };
      const store = deps.getStore();
      const project = store.committed;
      const bpb = barBeats(project.timeSignature);
      const splitBeat =
        atBeat !== undefined ? atBeat : (atBar as number) * bpb;
      const items = resolveClipGroupItems(project, store, clipIds);
      if (items.length === 0) {
        return {
          ok: false,
          error: "No clips to split (check clipIds or selection).",
        };
      }
      const { patches, newClipIds, splitCount } = buildSplitClipsPatches(
        items,
        splitBeat,
      );
      if (patches.length === 0 || splitCount === 0) {
        return {
          ok: false,
          error:
            "No clips were split (split position must be strictly inside each clip; locked clips are skipped).",
          splitBeat,
        };
      }
      deps.dispatch({ type: "COMMIT_PATCHES", patches });
      return {
        ok: true,
        splitBeat,
        splitClipCount: splitCount,
        newClipIds,
        note: "Split clip(s) immediately (undoable).",
      };
    }

    case "trimClip": {
      const body = input as {
        clipId: string;
        startBar?: number;
        endBar?: number;
        startBeat?: number;
        durationBeats?: number;
      };
      const store = deps.getStore();
      const project = store.committed;
      const bpb = barBeats(project.timeSignature);
      const maxBeat = project.lengthBars * bpb;
      let newStartBeat: number;
      let newEndBeat: number;
      if (body.startBeat !== undefined && body.durationBeats !== undefined) {
        newStartBeat = body.startBeat;
        newEndBeat = body.startBeat + body.durationBeats;
      } else {
        newStartBeat = (body.startBar as number) * bpb;
        newEndBeat = (body.endBar as number) * bpb;
      }
      const items = resolveClipGroupItems(project, store, [body.clipId]);
      const item = items[0];
      if (!item) {
        return { ok: false, error: `Clip not found: ${body.clipId}` };
      }
      const result = buildTrimClipPatches(
        item,
        newStartBeat,
        newEndBeat,
        maxBeat,
      );
      if (!result.ok) {
        return { ok: false, error: result.error };
      }
      deps.dispatch({ type: "COMMIT_PATCHES", patches: result.patches });
      return {
        ok: true,
        clipId: body.clipId,
        startBeat: newStartBeat,
        endBeat: newEndBeat,
        durationBeats: newEndBeat - newStartBeat,
        note: "Trimmed clip immediately (undoable).",
      };
    }

    case "moveClipsToTrack": {
      const { clipIds, trackId } = input as {
        clipIds?: string[];
        trackId: string;
      };
      const store = deps.getStore();
      const project = store.committed;
      const items = resolveClipGroupItems(project, store, clipIds);
      const result = buildMoveClipsToTrackPatches(items, trackId, project);
      if (!result.ok) {
        return { ok: false, error: result.error };
      }
      deps.dispatch({ type: "COMMIT_PATCHES", patches: result.patches });
      return {
        ok: true,
        trackId,
        movedClipIds: result.movedClipIds,
        note: "Moved clip(s) to track immediately (undoable).",
      };
    }

    case "setTrackMute": {
      const { trackId: rawTrackId, mute } = input as {
        trackId?: string;
        mute: boolean;
      };
      const project = deps.getStore().committed;
      const trackId =
        findMixChannel(project, rawTrackId ?? "")?.mute === undefined
          ? resolveTrackIdOrDefault(project, rawTrackId)
          : rawTrackId;
      if (!trackId) {
        return { ok: false, error: "No track found (provide trackId or select a track)." };
      }
      deps.dispatch(muteAction(project, trackId, mute));
      return { ok: true, trackId, mute, note: "Updated track mute (undoable)." };
    }

    case "mixTracks":
      return runMixTracks(input as Parameters<typeof runMixTracks>[0], deps);

    case "automateTracks":
      return runAutomateTracks(input as Parameters<typeof runAutomateTracks>[0], deps);

    case "groupTracks":
      return runGroupTracks(input as Parameters<typeof runGroupTracks>[0], deps);

    case "addSharedEffect":
      return runAddSharedEffect(input as Parameters<typeof runAddSharedEffect>[0], deps);

    case "removeGroupOrEffect":
      return runRemoveGroupOrEffect(input as Parameters<typeof runRemoveGroupOrEffect>[0], deps);

    case "setTrackSolo": {
      const { trackId: rawTrackId, solo } = input as {
        trackId?: string;
        solo: boolean;
      };
      const project = deps.getStore().committed;
      const trackId = project.groups.some(({ id }) => id === rawTrackId)
        ? rawTrackId
        : resolveTrackIdOrDefault(project, rawTrackId);
      if (!trackId) {
        return { ok: false, error: "No track found (provide trackId or select a track)." };
      }
      deps.dispatch({ type: "SET_CHANNEL_SOLO", channelId: trackId, solo });
      return { ok: true, trackId, solo, note: "Updated track solo (undoable)." };
    }
  }
}

function changeSections(
  deps: ChatToolDeps,
  action: StoreAction,
  summary: string,
): ToolResult {
  const before = deps.getStore().committed;
  deps.dispatch(action);
  const project = deps.getStore().committed;
  const sections = project.sections.map(({ id, name, startBar, endBar }) => ({
    id,
    name,
    startBar,
    endBar,
  }));
  if (project === before) {
    return {
      ok: false,
      error: "Nothing changed. Check the section id, and that the bars are free.",
      sections,
    };
  }
  return { ok: true, summary, sections };
}
