import { computeInpaintSourceWindowMs, sourceMsPerBeat } from "@composer/desktop/shared/music-inpaint-range";
import {
  MAX_EXTENSION_MS,
  MIN_EXTENSION_MS,
} from "@composer/desktop/shared/music-extend-schema";
import { madeWith } from "@composer/desktop/shared/music-provider";
import { barBeats } from "@composer/song/time-signature";
import { lockedAfterBar } from "@composer/song/insert-bars";
import { MusicGenerationError } from "@composer/desktop/shared/music-generation-failure";
import {
  MAX_PROJECT_BARS,
  sourceDurationForAudioClip,
  type AudioClip,
  type Project,
} from "@composer/song";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { resolveEditableClip } from "@/lib/music/add-generated-take";
import { decodeAssetChannels, LYRIA_SAMPLE_RATE } from "@/lib/music/decode-asset-channels";
import { assertGeneratedAudioPreviewGenerationFresh } from "@/lib/music/generated-audio-preview-stale";
import { replaceEditedAudio } from "@/lib/music/import-spliced-inpaint";
import { toInpaintClipContext } from "@/lib/music/inpaint-selection";
import { findAudioClipById } from "@/lib/music/inpaint-source-stale";
import type { JoinExtensionInput } from "@/lib/music/join-extension";
import type { JoinedExtensionFile } from "@/lib/music/join-extension.worker";
import { invokeMusicExtend } from "@/lib/music/music-ipc";
import {
  buildExtensionPatches,
  extensionJoin,
  hasRoomFor,
  type ExtensionJoin,
  type ExtensionPlace,
} from "@/lib/music/place-extension";
import { runWorker } from "@/lib/music/run-worker";

type ExtendInput = {
  clipId?: string;
  place: ExtensionPlace;
  atBar?: number;
  lengthBars: number;
  prompt: string;
  lyrics?: string;
  sectionName?: string;
  confirmUploadCost?: boolean;
};

/** Writes a new part before, inside or after a clip, and makes room for it. */
export async function runExtendAudioClip(
  input: ExtendInput,
  deps: ChatToolDeps,
): Promise<Record<string, unknown>> {
  const store = deps.getStore();
  const project = store.committed;
  const { clipIds } = project.selection;
  const clipId = input.clipId ?? (clipIds.length === 1 ? clipIds[0] : undefined);
  if (!clipId) {
    return { ok: false, error: "Select exactly one audio clip to make longer, or pass clipId." };
  }
  if (store.preview) {
    return {
      ok: false,
      error: "The song has a preview that is not applied yet. Ask the user to apply or reject it first, because this can move the rest of the song.",
    };
  }
  const editable = resolveEditableClip(project, clipId);
  if ("error" in editable) return { ok: false, error: editable.error };
  const { clip } = editable;
  const join = extensionJoin(project, clip, input.place, input.atBar);
  if ("error" in join) return { ok: false, error: join.error };
  const problem = placementProblem(project, clip, join, input.lengthBars);
  if (problem) return { ok: false, error: problem };

  const context = toInpaintClipContext(clip);
  const msPerBeat = sourceMsPerBeat(context, project.tempo);
  const msPerBar = msPerBeat * barBeats(project.timeSignature);
  const addedMs = Math.round(input.lengthBars * msPerBar);
  if (addedMs < MIN_EXTENSION_MS || addedMs > MAX_EXTENSION_MS) {
    const fewest = Math.ceil(MIN_EXTENSION_MS / msPerBar);
    const most = Math.floor(MAX_EXTENSION_MS / msPerBar);
    return {
      ok: false,
      error: `One new part can be ${fewest} to ${most} bars long at this tempo. Nothing was generated.`,
    };
  }

  const projectGeneration = deps.getProjectGeneration();
  const [channel] = await decodeAssetChannels(clip.assetPath);
  const fileMs = Math.floor((channel!.length * 1000) / LYRIA_SAMPLE_RATE);
  const inFile = (ms: number) => Math.min(fileMs, Math.round(ms));
  const playedMs = computeInpaintSourceWindowMs(context, project.tempo);
  const sourceWindowMs = { startMs: inFile(playedMs.startMs), endMs: inFile(playedMs.endMs) };
  const atMs = Math.min(
    sourceWindowMs.endMs,
    Math.max(sourceWindowMs.startMs, inFile(join.fileBeat * msPerBeat)),
  );
  const { generationMetadata } = clip;
  const extended = await invokeMusicExtend({
    projectGeneration,
    assetPath: clip.assetPath,
    providerSongId: generationMetadata?.providerSongId,
    sourceModelId: generationMetadata?.modelId,
    sourceLyrics:
      generationMetadata?.provider === "lyria" ? generationMetadata.lyrics : undefined,
    sourceProviderId: generationMetadata?.provider,
    place: join.place,
    atMs,
    sourceWindowMs,
    fileMs,
    addedMs,
    prompt: input.prompt,
    lyrics: input.lyrics,
    confirmUploadCost: input.confirmUploadCost ?? false,
  });
  if ("requiresUploadConfirmation" in extended) {
    return {
      status: "confirmation-required",
      requiresUpload: true,
      message: extended.message,
      note: "Ask the user to confirm the upload cost, then call extendAudioClip again with confirmUploadCost:true.",
    };
  }
  const { generationSuccess } = extended;
  if (!generationSuccess) throw new Error("The longer audio is missing its metadata.");
  const isLyria = generationSuccess.provider === "lyria";

  const samplesPerMs = LYRIA_SAMPLE_RATE / 1000;
  const samplesPerBeat = msPerBeat * samplesPerMs;
  const { file, reworked: joined } = await replaceEditedAudio({
    sourceAssetPath: clip.assetPath,
    edited: { ...extended, generationSuccess },
    projectGeneration,
    failure: "The new part could not be joined to the clip, so nothing was changed. The request may still be billed.",
    rework: (original, extendedChannels) =>
      joinInWorker({
        original,
        extended: extendedChannels,
        sampleRate: LYRIA_SAMPLE_RATE,
        place: join.place,
        at: join.fileBeat * samplesPerBeat,
        window: {
          start: playedMs.startMs * samplesPerMs,
          end: playedMs.endMs * samplesPerMs,
        },
        // ElevenLabs returns only the part of the file that plays.
        resultStartsAt: isLyria ? 0 : Math.round(sourceWindowMs.startMs * samplesPerMs),
        barSamples: msPerBar * samplesPerMs,
        bars: input.lengthBars,
        leadSamples: join.leadBeats * samplesPerBeat,
        maxReplacedBars: join.maxReplacedBars,
      }),
  });

  try {
    assertGeneratedAudioPreviewGenerationFresh(projectGeneration, deps.getProjectGeneration);
    const placed = placeInSong(deps, { input, clip, project, join, joined, samplesPerBeat, file: { ...file, generationSuccess } });
    return {
      status: "audio-generated",
      tool: "extendAudioClip",
      madeWith: madeWith(isLyria ? "lyria" : "elevenlabs"),
      clipId: placed.clip.id,
      barRange: placed.barRange,
      addedBars: joined.bars,
      requestedBars: input.lengthBars,
      ...(joined.replacedBars > 0 && { replacedEndingBars: joined.replacedBars }),
      restOfSongMovedLater: placed.movedLater,
      joinConfirmed: joined.joinConfirmed,
      note: "The new part is its own clip beside the existing audio, and is selected. One Undo takes everything back. To carry on after a new ending, call this again with the new clip.",
    };
  } catch (error) {
    await window.composer.files
      .deleteStagedAsset(file.assetPath, { projectGeneration })
      .catch(() => undefined);
    throw error;
  }
}

function placementProblem(
  project: Project,
  clip: AudioClip,
  join: ExtensionJoin,
  bars: number,
): string | null {
  if (Math.max(project.lengthBars, join.bar) + bars > MAX_PROJECT_BARS) {
    return "The song would be too long.";
  }
  const track = project.tracks.find(({ id }) => id === clip.trackId)!;
  if (track.locked) return `The track “${track.name}” is locked. Ask the user to unlock it first.`;
  if (hasRoomFor(project, clip, join, bars)) return null;
  const locked = lockedAfterBar(project, join.bar);
  return locked.length > 0
    ? `Everything after the new part has to move later, but these are locked: ${locked.join(", ")}. Ask the user to unlock them first.`
    : null;
}

function joinInWorker(input: JoinExtensionInput): Promise<JoinedExtensionFile> {
  return runWorker(
    new Worker(new URL("../music/join-extension.worker.ts", import.meta.url), {
      type: "module",
    }),
    input,
    [...input.original, ...input.extended].map((channel) => channel.buffer as ArrayBuffer),
  );
}

/** What a join depends on. The clip may have been moved meanwhile, which is fine. */
function playsTheSame(before: AudioClip, after: AudioClip): boolean {
  return (
    before.assetPath === after.assetPath &&
    before.sourceOffsetBeats === after.sourceOffsetBeats &&
    before.durationBeats === after.durationBeats &&
    sourceDurationForAudioClip(before) === sourceDurationForAudioClip(after) &&
    before.alignment?.sourceSecondsPerBeat === after.alignment?.sourceSecondsPerBeat
  );
}

function placeInSong(
  deps: ChatToolDeps,
  made: Pick<Parameters<typeof buildExtensionPatches>[0], "joined" | "file" | "samplesPerBeat"> & {
    input: ExtendInput;
    /** The clip, song and join that the request was made for. */
    clip: AudioClip;
    project: Project;
    join: ExtensionJoin;
  },
) {
  const { input, joined } = made;
  const project = deps.getStore().committed;
  const clip = findAudioClipById(project, made.clip.id);
  const movedBars =
    ((clip?.startBeat ?? 0) - made.clip.startBeat) / barBeats(project.timeSignature);
  const join =
    clip &&
    playsTheSame(made.clip, clip) &&
    project.tempo === made.project.tempo &&
    barBeats(project.timeSignature) === barBeats(made.project.timeSignature) &&
    Number.isInteger(movedBars)
      ? extensionJoin(project, clip, made.join.place, made.join.bar + movedBars)
      : null;
  if (!clip || !join || "error" in join) {
    throw new MusicGenerationError(
      "The clip was changed or removed while the new part was being made, so it was not added. The request may still be billed.",
    );
  }
  const problem = placementProblem(project, clip, join, joined.bars);
  if (problem) {
    throw new MusicGenerationError(`The new part was not added. ${problem} The request may still be billed.`);
  }

  const placed = buildExtensionPatches({
    ...made,
    project,
    clip,
    join,
    prompt: input.prompt,
    sectionName: input.sectionName,
  });
  deps.dispatch({ type: "COMMIT_PATCHES", patches: placed.patches });
  const { selection } = deps.getStore().committed;
  const [selectedId, ...others] = selection.clipIds;
  // Unless the user has moved on to something else meanwhile.
  if (others.length === 0 && (selectedId === undefined || selectedId === clip.id)) {
    deps.dispatch({
      type: "SET_SELECTION",
      selection: {
        ...selection,
        trackIds: [clip.trackId],
        clipIds: [placed.clip.id],
        noteIds: [],
        barRange: placed.barRange,
      },
    });
  }
  return placed;
}
