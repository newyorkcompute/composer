import { barBeats } from "@composer/song/time-signature";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { buildGenerationSuccessMetadata } from "@/lib/music/audio-generation-preview";
import {
  commitGeneratedTake,
  matchingTakeGain,
  TAKE_NOTE,
  UNHEARD_TAKE_NOTE,
  type GeneratedTake,
} from "@/lib/music/add-generated-take";
import { alignGeneratedTake } from "@/lib/music/generated-audio-preview";
import { assertGeneratedAudioPreviewGenerationFresh } from "@/lib/music/generated-audio-preview-stale";
import {
  activeTakeFit,
  findMidiClipById,
  sourceDurationForAudioClip,
  takeChoice,
  type AudioClip,
  type BarRange,
} from "@composer/song";
import { findAudioClipById } from "@/lib/music/find-audio-clip";
import { assembleClipGenerationMetadata } from "@composer/song/music-generation-provenance";
import type { ImportedAudioFile } from "../../../shared/ipc";

/** Matches a take's loudness, adds it to its clip and describes the result. */
export async function placeTake(
  input: {
    tool: string;
    source: AudioClip;
    take: GeneratedTake;
    /** Off for an edit of a few bars, which must leave the other bars as they were. */
    matchLoudness: boolean;
    projectGeneration: number;
    /** Throws if the request was stopped meanwhile. */
    assertActive?: () => void;
  },
  deps: ChatToolDeps,
): Promise<Record<string, unknown>> {
  const { source, take } = input;
  const gain = input.matchLoudness
    ? await matchingTakeGain(source, take, deps.getStore().committed.tempo)
    : activeTakeFit(source).gain;
  assertGeneratedAudioPreviewGenerationFresh(
    input.projectGeneration,
    deps.getProjectGeneration,
  );
  input.assertActive?.();
  const added = commitGeneratedTake(deps, source, take, gain);
  return {
    status: "audio-generated",
    tool: input.tool,
    clipId: added.clip.id,
    takeNumber: added.takeNumber,
    takeCount: added.takeCount,
    note: added.clip.takeParts ? UNHEARD_TAKE_NOTE : TAKE_NOTE,
  };
}

/** Puts a newly generated file into an existing clip as its next take. */
export async function placeGeneratedAudioTake(
  input: {
    source: AudioClip;
    imported: ImportedAudioFile;
    prompt: string;
    providerPrompt: string;
    musicLengthMs: number;
    barRange: BarRange;
    fullSong: boolean;
    projectGeneration: number;
  },
  deps: ChatToolDeps,
): Promise<Record<string, unknown>> {
  const { source, imported, providerPrompt } = input;
  // The new audio starts on a bar line. The clip may start later in that bar.
  const beatsPerBar = barBeats(deps.getStore().committed.timeSignature);
  const sourceOffsetBeats = Math.max(
    0,
    source.startBeat - input.barRange.startBar * beatsPerBar,
  );
  const { alignment, firstBeatOffset } = await alignGeneratedTake(
    {
      ...input,
      maxDurationBeats: sourceOffsetBeats + sourceDurationForAudioClip(source),
    },
    source.id,
    deps,
  );
  return placeTake(
    {
      tool: "generateAudio",
      source,
      take: {
        assetPath: imported.assetPath,
        sourceOffsetBeats: sourceOffsetBeats + firstBeatOffset,
        alignment,
        generationMetadata: assembleClipGenerationMetadata({
          userPrompt: input.prompt.trim(),
          barRange: input.barRange,
          musicLengthMs: input.musicLengthMs,
          success: buildGenerationSuccessMetadata({ imported, providerPrompt }),
          providerPrompt,
        }),
      },
      matchLoudness: true,
      projectGeneration: input.projectGeneration,
    },
    deps,
  );
}

export function runSwitchTake(
  input: { clipId?: string; takeNumber: number },
  deps: ChatToolDeps,
): Record<string, unknown> {
  const { committed } = deps.getStore();
  const { clipIds } = committed.selection;
  const clipId = input.clipId ?? (clipIds.length === 1 ? clipIds[0] : undefined);
  const clip = clipId
    ? (findAudioClipById(committed, clipId) ?? findMidiClipById(committed, clipId)?.clip)
    : undefined;
  if (!clip) return { ok: false, error: "Select one clip, or pass clipId." };
  if (clip.locked) return { ok: false, error: "That clip is locked." };
  const available = takeChoice(clip).numbers;
  if (!available.includes(input.takeNumber)) {
    return {
      ok: false,
      error: `That clip has no take ${input.takeNumber}. Its takes are ${available.join(", ")}.`,
    };
  }
  deps.dispatch({
    type: "SELECT_CLIP_TAKE",
    clipId: clip.id,
    takeNumber: input.takeNumber,
  });
  return { ok: true, clipId: clip.id, takeNumber: input.takeNumber, available };
}
