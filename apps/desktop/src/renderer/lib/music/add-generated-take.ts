import type { AudioClipAlignment } from "@composer/desktop/shared/audio-clip-alignment";
import { computeAudioClipPlaybackTiming } from "@composer/desktop/shared/audio-clip-playback-timing";
import { MAX_CLIP_TAKES } from "@composer/desktop/shared/clip-take-assets";
import type { AudioGenerationMetadata } from "@composer/desktop/shared/music-generation-provenance";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import {
  activeTakeFit,
  addClipTake,
  clipTakes,
  mergeIntoPreview,
  resolveProject,
  sourceDurationForAudioClip,
  type AudioClip,
  type BarRange,
  type Project,
} from "@/lib/project";
import { decodeAssetChannels, LYRIA_SAMPLE_RATE } from "./decode-asset-channels";
import { findAudioClipById } from "./inpaint-source-stale";
import type { MatchTakeGainInput } from "./match-take-gain";
import { registerPendingPreviewAsset } from "./pending-preview-assets";
import { runWorker } from "./run-worker";

/** The clip a new take was made for is gone, or now plays different audio. */
export class TakeClipChangedError extends Error {
  constructor() {
    super(
      "The clip was removed or replaced while the new take was being made, so the take was not added. The request may still be billed.",
    );
  }
}

/** The clip a new take is for, or why it cannot have one. */
export function resolveTakeClip(
  project: Project,
  clipId: string,
): { clip: AudioClip } | { error: string } {
  const clip = findAudioClipById(project, clipId);
  if (!clip) return { error: `Audio clip not found: ${clipId}.` };
  if (clip.locked) return { error: "That clip is locked. Unlock it first." };
  if (clipTakes(clip).length >= MAX_CLIP_TAKES) {
    return {
      error: `That clip already has ${MAX_CLIP_TAKES} takes. Ask the user to remove some first.`,
    };
  }
  return { clip };
}

/** The whole bars a clip plays before it repeats. */
export function takeBarRange(clip: AudioClip, project: Project): BarRange {
  const { beatsPerBar } = project.timeSignature;
  const endBeat = clip.startBeat + sourceDurationForAudioClip(clip);
  return {
    startBar: Math.floor(clip.startBeat / beatsPerBar + 1e-6),
    endBar: Math.ceil(endBeat / beatsPerBar - 1e-6),
  };
}

export interface GeneratedTake {
  assetPath: string;
  /** Where in the new file the clip starts, for `source` as it was then. */
  sourceOffsetBeats: number;
  alignment?: AudioClipAlignment;
  generationMetadata: AudioGenerationMetadata;
}

/** The part of a clip's file that it plays, as samples. */
async function decodePlayedAudio(
  clip: Pick<AudioClip, "assetPath" | "sourceOffsetBeats" | "alignment">,
  playDurationBeats: number,
  projectTempoBpm: number,
): Promise<Float32Array[]> {
  const { sourceOffsetSeconds, sourceDurationSeconds } =
    computeAudioClipPlaybackTiming({
      sourceOffsetBeats: clip.sourceOffsetBeats,
      timelineOffsetBeats: 0,
      playDurationBeats,
      projectTempoBpm,
      alignment: clip.alignment,
    });
  const start = Math.round(sourceOffsetSeconds * LYRIA_SAMPLE_RATE);
  const length = Math.round(sourceDurationSeconds * LYRIA_SAMPLE_RATE);
  const channels = await decodeAssetChannels(clip.assetPath);
  return channels.map((channel) => channel.slice(start, start + length));
}

/** Gain that makes a take as loud as `source` plays now. */
export async function matchingTakeGain(
  source: AudioClip,
  take: GeneratedTake,
  tempoBpm: number,
): Promise<number> {
  const referenceGain = activeTakeFit(source).gain;
  try {
    const beats = sourceDurationForAudioClip(source);
    const [reference, next] = await Promise.all([
      decodePlayedAudio(source, beats, tempoBpm),
      decodePlayedAudio(take, beats, tempoBpm),
    ]);
    const input: MatchTakeGainInput = { reference, referenceGain, take: next };
    return await runWorker(
      new Worker(new URL("./match-take-gain.worker.ts", import.meta.url), {
        type: "module",
      }),
      input,
      [...reference, ...next].map((channel) => channel.buffer as ArrayBuffer),
    );
  } catch {
    // The user has paid for this take, so add it even if it cannot be measured.
    return referenceGain;
  }
}

/** Adds a take to its clip and plays it. The clip's other takes are kept. */
export function commitGeneratedTake(
  deps: ChatToolDeps,
  source: AudioClip,
  take: GeneratedTake,
  gain: number,
): { clip: AudioClip; takeNumber: number; takeCount: number } {
  const store = deps.getStore();
  const isCommitted = findAudioClipById(store.committed, source.id) !== undefined;
  const current = findAudioClipById(
    isCommitted ? store.committed : resolveProject(store),
    source.id,
  );
  // The user may have switched takes, moved or trimmed the clip in the meantime.
  const stillHasSource =
    current &&
    clipTakes(current).some(({ assetPath }) => assetPath === source.assetPath);
  if (!stillHasSource) throw new TakeClipChangedError();

  const { sourceOffsetBeats, ...audio } = take;
  const clip = addClipTake(current, {
    ...audio,
    gain,
    shiftBeats:
      sourceOffsetBeats -
      source.sourceOffsetBeats +
      activeTakeFit(source).shiftBeats,
  });
  const patches = [
    {
      type: "replaceAudioClip" as const,
      trackId: clip.trackId,
      clipId: clip.id,
      clip,
    },
  ];
  if (isCommitted) {
    deps.dispatch({ type: "COMMIT_PATCHES", patches });
  } else {
    // The clip was made earlier in this turn and is still a preview.
    const id = `take-${clip.id}-${clip.take!.number}`;
    const transaction = mergeIntoPreview(store, {
      takes: [{ id, name: clip.name, patches }],
      activeTakeId: id,
    });
    deps.dispatch({
      type: "START_PREVIEW",
      transaction: { ...transaction, autoApply: store.preview?.autoApply },
    });
    registerPendingPreviewAsset(take.assetPath, deps.getProjectGeneration());
  }
  return {
    clip,
    takeNumber: clip.take!.number,
    takeCount: clipTakes(clip).length,
  };
}

export const TAKE_NOTE =
  "The new version is now playing as another take of the same clip. Earlier takes are kept. The user can switch between them, or remove them, under Takes after double-clicking the clip, also while the song plays. Takes are matched in loudness.";
