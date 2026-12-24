import { barBeats } from "@composer/song/time-signature";
import type { MusicLayerResult } from "@composer/desktop/shared/music-layer-schema";
import {
  analyzeGridDurationDrift,
  buildAudioClipAlignment,
} from "@composer/song/audio-clip-alignment";
import { formatBars } from "@composer/song/format-bars";
import {
  assembleClipGenerationMetadata,
  MAX_GENERATION_PROMPT_LENGTH,
} from "@composer/song/music-generation-provenance";
import { MusicGenerationError } from "@composer/desktop/shared/music-generation-failure";
import {
  madeWith,
  musicPrice,
  missingMusicProviderMessage,
  musicProviderFor,
} from "@composer/desktop/shared/music-provider";
import type { ImportedAudioFile } from "../../../shared/ipc";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { placeTake } from "@/lib/agent/chat-tools-takes";
import { fitClipWithinProject } from "@composer/song/clip-edit";
import { barRangesEqual } from "@composer/song/section-edit";
import { resolveTakeClip, takeBarRange } from "@/lib/music/add-generated-take";
import type { CutLayer, CutLayerInput } from "@/lib/music/cut-layer";
import {
  decodeChannels,
  LYRIA_SAMPLE_RATE,
} from "@/lib/music/decode-asset-channels";
import {
  isVocalName,
  layerSectionProblem,
  layerTracks,
  MIN_MIX_SECONDS,
  mixLayerSection,
  type LayerMix,
} from "@/lib/music/layer-mix";
import { sectionSeconds } from "@/lib/music/bounce-section";
import {
  invokeMusicAddLayer,
  isMusicCancelledError,
} from "@/lib/music/music-ipc";
import { registerPendingPreviewAsset } from "@/lib/music/pending-preview-assets";
import { runWorker } from "@/lib/music/run-worker";
import {
  createClipId,
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  type AudioClip,
  type BarRange,
  type Project,
} from "@composer/song";
import { resolveProject } from "@composer/song/store";
import { mergeIntoPreview } from "@composer/song/preview-transaction";

const MAX_UNREPORTED_GAP_SECONDS = 0.25;
/** A name that keeps the track out of later uploads, since Lyria refuses vocals. */
const VOCAL_PART = "lead vocal";

/** One request writes the part and a second one returns it on its own. */
const LAYER_JOB = { requests: 2 };

type AddLayerInput = {
  prompt: string;
  part: string;
  otherParts: string;
  vocals?: boolean;
  lyrics?: string;
  barRange?: BarRange;
  newTakeOfClipId?: string;
  confirmUploadCost?: boolean;
};

/** The project was closed or replaced while the layer was being made. */
export class LayerProjectChangedError extends Error {}

export async function runAddLayer(
  toolInput: AddLayerInput,
  deps: ChatToolDeps,
): Promise<Record<string, unknown>> {
  const providers = await window.composer.settings.getMusicProvider();
  if (!musicProviderFor(providers, "addLayer")) {
    return { ok: false, error: missingMusicProviderMessage("addLayer") };
  }

  const projectGeneration = deps.getProjectGeneration();
  // Includes a part added earlier in the same turn, which is still a preview.
  const current = resolveProject(deps.getStore());
  let takeSource: AudioClip | undefined;
  if (toolInput.newTakeOfClipId) {
    const takeClip = resolveTakeClip(current, toolInput.newTakeOfClipId);
    if ("error" in takeClip) return { ok: false, error: takeClip.error };
    takeSource = takeClip.clip;
  }
  const isSung =
    toolInput.lyrics !== undefined ||
    (toolInput.vocals ?? (takeSource ? isVocalName(takeSource.name) : false));
  const input = isSung ? { ...toolInput, part: VOCAL_PART } : toolInput;
  // Lyria must not hear the take it is replacing, or it would play along with it.
  const project = takeSource ? withoutClip(current, takeSource.id) : current;
  const selected = takeSource
    ? takeBarRange(takeSource, project)
    : (input.barRange ?? project.selection.barRange);
  if (!selected) {
    return { ok: false, error: "Select the bars the new layer should fit." };
  }
  const barRange = {
    startBar: selected.startBar,
    endBar: Math.min(selected.endBar, project.lengthBars),
  };
  const problem = layerSectionProblem(project, barRange);
  if (problem) return { ok: false, error: problem };
  // A shorter section is repeated for Lyria, which would sing on past its end.
  if (isSung && sectionSeconds(project, barRange) < MIN_MIX_SECONDS) {
    const bars = Math.ceil(
      (MIN_MIX_SECONDS * project.tempo) / 60 / barBeats(project.timeSignature),
    );
    return {
      ok: false,
      error: `Singing needs at least ${MIN_MIX_SECONDS} seconds, which is ${bars} bars at this tempo. Offer a longer range that has something playing.`,
    };
  }

  if (clipPrompt(input).length > MAX_GENERATION_PROMPT_LENGTH) {
    return {
      ok: false,
      error: `The prompt and lyrics together can be ${MAX_GENERATION_PROMPT_LENGTH} characters at most. Shorten the prompt, or offer to sing the song in parts.`,
    };
  }

  const tracks = layerTracks(project, barRange);
  const leftOutOfUpload = tracks.vocals.map(({ name }) => name);
  if (
    input.confirmUploadCost &&
    (!input.barRange || (takeSource && !barRangesEqual(input.barRange, barRange)))
  ) {
    return {
      ok: false,
      error: takeSource
        ? `The clip now covers ${formatBars(barRange)}. Pass the barRange the user agreed to, or ask again if the clip has moved.`
        : "Pass the barRange the user agreed to. The selection may have changed since.",
    };
  }
  if (!input.confirmUploadCost) {
    return {
      status: "confirmation-required",
      requiresUpload: true,
      message: `Composer will upload a mix of ${formatBars(barRange)} to Google and make two paid Google Lyria requests, ${musicPrice("lyria", LAYER_JOB)} in total. It takes about a minute.`,
      barRange,
      uploads: tracks.mixed.map(({ name }) => name),
      leftOutOfUpload,
      note: "Tell the user this, including which tracks are uploaded and left out. If any uploaded track has vocals, ask the user to mute it. If they agree, call addLayer again with confirmUploadCost:true and this barRange.",
    };
  }

  return await invokeMusicAddLayer(
    {
      description: input.prompt,
      part: input.part,
      otherParts: input.otherParts,
      ...(isSung && { voice: { lyrics: input.lyrics } }),
      tempoBpm: project.tempo,
      confirmUploadCost: true,
    },
    () => mixLayerSection(project, barRange),
    async ({ mix, result }, assertActive) => {
      try {
        return {
          ...(await placeLayer({
            input,
            isSung,
            deps,
            projectGeneration,
            project,
            takeSource,
            barRange,
            mix,
            result,
            assertActive,
          })),
          leftOutOfUpload,
        };
      } catch (error) {
        if (
          error instanceof LayerProjectChangedError ||
          isMusicCancelledError(error)
        ) {
          throw error;
        }
        const reason = error instanceof Error ? ` ${error.message}` : "";
        throw new MusicGenerationError(
          `Lyria made the layer, but Composer could not add it. The requests may still be billed, so ask the user before trying again.${reason}`,
        );
      }
    },
  );
}

async function placeLayer({
  input,
  isSung,
  deps,
  projectGeneration,
  project,
  takeSource,
  barRange,
  mix,
  result,
  assertActive,
}: {
  input: AddLayerInput;
  isSung: boolean;
  deps: ChatToolDeps;
  /** From before the request, to notice a project switch while it ran. */
  projectGeneration: number;
  project: Project;
  /** The clip this layer is a new take of, if any. */
  takeSource?: AudioClip;
  barRange: BarRange;
  mix: LayerMix;
  result: MusicLayerResult;
  assertActive: () => void;
}): Promise<Record<string, unknown>> {
  const assertCanPlace = () => {
    assertActive();
    if (deps.getProjectGeneration() !== projectGeneration) {
      throw new LayerProjectChangedError();
    }
  };

  assertCanPlace();
  const { wav, timingConfirmed, missingSeconds } = await cutLayerInWorker(
    mix,
    result,
  );
  assertCanPlace();
  const imported = await window.composer.files.importAudioData(
    `lyria-layer-${Date.now()}.wav`,
    wav,
    { projectGeneration },
  );

  try {
    assertCanPlace();
    const { clip, track } = buildLayer(input, project, barRange, imported, result);
    // A voice usually stops before the last bar does.
    const notes = layerNotes(timingConfirmed, isSung ? 0 : missingSeconds);
    if (takeSource) {
      const placed = await placeTake(
        {
          tool: "addLayer",
          source: takeSource,
          take: {
            assetPath: clip.assetPath,
            // The layer starts on a bar line. The clip may have been trimmed since.
            sourceOffsetBeats: takeSource.startBeat - clip.startBeat,
            alignment: clip.alignment,
            generationMetadata: clip.generationMetadata!,
          },
          matchLoudness: true,
          projectGeneration,
          assertActive: assertCanPlace,
        },
        deps,
      );
      return {
        ...placed,
        madeWith: madeWith("lyria", LAYER_JOB),
        barRange,
        timingConfirmed,
        note: [placed.note, ...notes].join(" "),
      };
    }

    const store = deps.getStore();
    const current = resolveProject(store);
    const fitted = fitClipWithinProject(
      clip.startBeat,
      clip.durationBeats,
      current.lengthBars,
      barBeats(current.timeSignature),
    );
    if (!fitted) {
      throw new Error("The bars this layer was made for are no longer in the project.");
    }
    const take = {
      id: `take-layer-${clip.id}`,
      name: clip.name,
      description: `Layer for ${formatBars(barRange)}`,
      patches: [
        { type: "addAudioTrack" as const, track },
        {
          type: "addAudioClip" as const,
          trackId: track.id,
          clip: { ...clip, ...fitted },
        },
      ],
      // Unless the user has moved on to something else meanwhile.
      ...(sameItems(current.selection.clipIds, project.selection.clipIds) && {
        selection: {
          ...current.selection,
          trackIds: [track.id],
          clipIds: [clip.id],
          noteIds: [],
        },
      }),
    };
    const transaction = mergeIntoPreview(store, {
      autoApply: true,
      takes: [take],
      activeTakeId: take.id,
    });
    deps.dispatch({ type: "START_PREVIEW", transaction });
    registerPendingPreviewAsset(imported.assetPath, projectGeneration);
    return {
      status: "audio-generated",
      tool: "addLayer",
      madeWith: madeWith("lyria", LAYER_JOB),
      barRange,
      targetTrack: track.name,
      timingConfirmed,
      note: [
        transaction.autoApply
          ? "The layer is on its own new track, with Undo."
          : "The layer is previewed on its own new track, together with other edits. The user must click Apply to keep it.",
        "The user's own audio was not changed.",
        ...notes,
      ].join(" "),
    };
  } catch (error) {
    await window.composer.files
      .deleteStagedAsset(imported.assetPath, { projectGeneration })
      .catch(() => undefined);
    throw error;
  }
}

/** Saved with the clip. Includes the lyrics, so that a later take can sing them again. */
function clipPrompt({ prompt, lyrics }: AddLayerInput): string {
  return lyrics ? `${prompt}\n\nLyrics:\n${lyrics}` : prompt;
}

function sameItems(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

function layerNotes(timingConfirmed: boolean, missingSeconds: number): string[] {
  return [
    "Other parts can occasionally leak into a layer. Suggest listening to it on its own.",
    ...(timingConfirmed
      ? []
      : [
          "Composer could not check this layer's timing. Tell the user it may be slightly early or late and need nudging.",
        ]),
    ...(missingSeconds > MAX_UNREPORTED_GAP_SECONDS
      ? [
          `Lyria stopped early, so the last ${missingSeconds.toFixed(1)} seconds of the layer are silent. Tell the user.`,
        ]
      : []),
  ];
}

function withoutClip(project: Project, clipId: string): Project {
  return {
    ...project,
    tracks: project.tracks.map((track) =>
      track.kind === "audio"
        ? { ...track, clips: track.clips.filter(({ id }) => id !== clipId) }
        : track,
    ),
  };
}

async function cutLayerInWorker(
  mix: LayerMix,
  result: MusicLayerResult,
): Promise<CutLayer> {
  const [arrangement, layer] = await Promise.all(
    [result.arrangement, result.layer].map((audio) =>
      decodeChannels(audio.slice().buffer as ArrayBuffer),
    ),
  );
  const input: CutLayerInput = {
    mix: mix.channels,
    arrangement: arrangement!,
    layer: layer!,
    sampleRate: LYRIA_SAMPLE_RATE,
    length: mix.sectionLength,
  };
  return runWorker(
    new Worker(new URL("../music/cut-layer.worker.ts", import.meta.url), {
      type: "module",
    }),
    input,
    [...input.mix, ...input.arrangement, ...input.layer].map(
      (channel) => channel.buffer as ArrayBuffer,
    ),
  );
}

function buildLayer(
  input: AddLayerInput,
  project: Project,
  barRange: BarRange,
  imported: ImportedAudioFile,
  result: MusicLayerResult,
) {
  const beatsPerBar = barBeats(project.timeSignature);
  const durationBeats = (barRange.endBar - barRange.startBar) * beatsPerBar;
  const name = input.part.charAt(0).toUpperCase() + input.part.slice(1);
  const track = createEmptyAudioTrack(name);
  // The song ID names Lyria's untrimmed solo. Without it, the next edit starts
  // from what the user actually hears.
  const { providerSongId: _untrimmedSongId, ...success } =
    result.generationSuccess;
  const clip: AudioClip = {
    id: createClipId("audio-layer"),
    trackId: track.id,
    name,
    startBeat: barRange.startBar * beatsPerBar,
    durationBeats,
    assetPath: imported.assetPath,
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    generationMetadata: assembleClipGenerationMetadata({
      userPrompt: clipPrompt(input),
      barRange,
      musicLengthMs: Math.round((durationBeats * 60_000) / project.tempo),
      success,
    }),
    // Follows later tempo changes, like the loops it was written for.
    alignment: buildAudioClipAlignment(
      "stretch",
      analyzeGridDurationDrift({
        sourceDurationBeats: durationBeats,
        requestedDurationBeats: durationBeats,
        tempoBpm: project.tempo,
      }),
      project.tempo,
    ),
  };
  return { clip, track };
}
