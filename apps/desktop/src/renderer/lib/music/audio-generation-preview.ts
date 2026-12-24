import { barBeats } from "@composer/desktop/shared/time-signature";
import { fitClipWithinProject } from "@/lib/editor/clip-edit";
import {
  analyzeGridDurationDrift,
  buildAudioClipAlignment,
  resolveClipDurationBeatsForMode,
  resolveDefaultAlignmentMode,
  UNAVAILABLE_BEAT_DETECTION_EVIDENCE,
  type BeatDetectionEvidence,
} from "@composer/desktop/shared/audio-clip-alignment";
import {
  createClipId,
  DEFAULT_AUDIO_CLIP_FIELDS,
  type AudioClip,
  type BarRange,
  type Project,
  type ProjectPatch,
  type TrackId,
} from "@/lib/project";
import type { ImportedAudioFile } from "../../../shared/ipc";
import {
  assembleClipGenerationMetadata,
  parseMusicGenerationSuccessMetadata,
  type MusicGenerationSuccessMetadata,
} from "@composer/desktop/shared/music-generation-provenance";
import type { CompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import {
  DEFAULT_MUSIC_BAR_COUNT,
  type MusicGenerationTiming,
} from "./elevenlabs-generation";

export interface AudioGenerationTarget {
  trackId: TrackId;
  barRange: BarRange;
}

export interface AudioGenerationResult {
  clip: AudioClip;
  patches: readonly ProjectPatch[];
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

function clipNameFromPrompt(prompt: string): string {
  const normalized = prompt.trim().replace(/\s+/g, " ");
  if (normalized.length <= 44) return normalized;
  return `${normalized.slice(0, 43).trimEnd()}…`;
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

/**
 * @deprecated Internal test helper for the direct UI generation clip path.
 * Production UX uses async preview placement with beat detection; do not call from app flows.
 */
export function buildAudioGenerationResult(input: {
  project: Project;
  target: AudioGenerationTarget;
  imported: ImportedAudioFile;
  durationBeats: number;
  prompt: string;
  providerPrompt?: string;
  compositionPlan?: CompositionPlan;
  timing: MusicGenerationTiming;
  generatedAt?: string;
  beatDetectionEvidence?: BeatDetectionEvidence;
}): AudioGenerationResult {
  const track = input.project.tracks.find(
    (candidate) => candidate.id === input.target.trackId,
  );
  if (!track || track.kind !== "audio") {
    throw new Error("The target audio track is no longer available.");
  }

  const requestedDurationBeats =
    (input.target.barRange.endBar - input.target.barRange.startBar) *
    barBeats(input.project.timeSignature);
  const beatEvidence =
    input.beatDetectionEvidence ?? UNAVAILABLE_BEAT_DETECTION_EVIDENCE;
  const analysis = analyzeGridDurationDrift({
    sourceDurationBeats: input.durationBeats,
    requestedDurationBeats,
    tempoBpm: input.project.tempo,
  });
  const mode = resolveDefaultAlignmentMode(
    analysis,
    input.project.tempo,
    beatEvidence,
  );
  const targetDurationBeats = resolveClipDurationBeatsForMode(
    mode,
    input.durationBeats,
    requestedDurationBeats,
  );
  const fitted = fitClipWithinProject(
    input.timing.startBeat,
    targetDurationBeats,
    input.project.lengthBars,
    barBeats(input.project.timeSignature),
  );
  if (!fitted) {
    throw new Error("Generated audio does not fit in the project timeline.");
  }

  const success = buildGenerationSuccessMetadata({
    imported: input.imported,
    providerPrompt: input.providerPrompt,
    compositionPlan: input.compositionPlan,
  });
  const generationMetadata = assembleClipGenerationMetadata({
    userPrompt: input.prompt,
    barRange: input.target.barRange,
    musicLengthMs: input.timing.musicLengthMs,
    generatedAt: input.generatedAt,
    success,
    providerPrompt: input.providerPrompt,
    compositionPlan: input.compositionPlan,
  });
  const alignment = buildAudioClipAlignment(
    mode,
    analysis,
    input.project.tempo,
    fitted.durationBeats < targetDurationBeats,
    beatEvidence,
  );

  const clip: AudioClip = {
    id: createClipId("audio-ai"),
    trackId: track.id,
    name: clipNameFromPrompt(input.prompt),
    startBeat: fitted.startBeat,
    durationBeats: fitted.durationBeats,
    assetPath: input.imported.assetPath,
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    generationMetadata,
    alignment,
  };
  return {
    clip,
    patches: [{ type: "addAudioClip", trackId: track.id, clip }],
  };
}
