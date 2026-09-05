import { fitClipWithinProject } from "@/lib/editor/clip-edit";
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
 * @internal Exported for unit tests of the direct UI generation clip path.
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
}): AudioGenerationResult {
  const track = input.project.tracks.find(
    (candidate) => candidate.id === input.target.trackId,
  );
  if (!track || track.kind !== "audio") {
    throw new Error("The target audio track is no longer available.");
  }

  const targetDurationBeats =
    (input.target.barRange.endBar - input.target.barRange.startBar) *
    input.project.timeSignature.beatsPerBar;
  const fitted = fitClipWithinProject(
    input.timing.startBeat,
    Math.min(input.durationBeats, targetDurationBeats),
    input.project.lengthBars,
    input.project.timeSignature.beatsPerBar,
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
  };
  return {
    clip,
    patches: [{ type: "addAudioClip", trackId: track.id, clip }],
  };
}
