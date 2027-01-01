import { cleanupStagedAsset } from "@/lib/music/cleanup-staged-asset";
import { barBeats } from "@composer/song/time-signature";
import type { MusicLayerResult } from "@composer/ai-music/music-layer-schema";
import {
  analyzeGridDurationDrift,
  buildAudioClipAlignment,
} from "@composer/song/audio-clip-alignment";
import { formatBars } from "@composer/song/format-bars";
import {
  assembleClipGenerationMetadata,
  MAX_GENERATION_PROMPT_LENGTH,
} from "@composer/song/music-generation-provenance";
import { MusicGenerationError } from "@composer/ai-music/errors";
import {
  missingMusicProviderMessage,
  MUSIC_PROVIDER_NAMES,
  musicProvidersFor,
  type MusicProviderId,
} from "@composer/ai-music/music-provider";
import { murekaPartType } from "@composer/ai-music/mureka-limits";
import { madeWith } from "@/lib/music/music-prices";
import type { ImportedAudioFile } from "../../../shared/ipc";
import { BARS_NOT_NAMED } from "@/lib/agent/bars-not-named";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { placeTake } from "@/lib/agent/chat-tools-takes";
import { fitClipWithinProject } from "@composer/song/clip-edit";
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
  invokeTrackedMusicRequest,
  isMusicCancelledError,
  MusicCancelledError,
} from "@/lib/music/music-ipc";
import { isMusicRequestTracked } from "@/lib/music/music-request-tracker";
import { registerPendingPreviewAsset } from "@/lib/music/pending-preview-assets";
import { layerStem, splitLayer, splittableStem, type LayerStem } from "@/lib/music/split-layer";
import { shortName } from "@/lib/music/short-name";
import { runWorker } from "@/lib/music/run-worker";
import {
  clipLyrics,
  createClipId,
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  type AudioClip,
  type BarRange,
  type Project,
} from "@composer/song";
import { resolveProject } from "@composer/song/helpers";
import { mergeIntoPreview } from "@composer/song/preview-transaction";

const MAX_UNREPORTED_GAP_SECONDS = 0.25;
/** A name that keeps the track out of later uploads, since Lyria refuses vocals. */
const VOCAL_PART = "lead vocal";

/**
 * With Lyria, one request writes the part and a second one returns it on its own. Google doesn't
 * charge for one it blocks.
 */
const layerPrice = ({ providerId, wasSplit }: { providerId: MusicProviderId; wasSplit: boolean }) =>
  providerId === "lyria"
    ? madeWith("lyria", { requests: wasSplit ? 1 : 2 })
    : madeWith(providerId, { isPart: true });

/** Mureka writes instruments of the kinds it offers. Lyria writes anything, also a voice. */
const canWritePart = (providerId: MusicProviderId, { part, isSung }: { part: string; isSung: boolean }) =>
  providerId !== "mureka" || (!isSung && murekaPartType(part) !== null);

type CompleteLayer = MusicLayerResult & { layer: Uint8Array };

type AddLayerInput = {
  prompt: string;
  part: string;
  otherParts: string;
  vocals?: boolean;
  lyrics?: string;
  barRange?: BarRange;
  newTakeOfClipId?: string;
};

/** Writes music that doesn't hear the song. */
type GenerateAlone = (
  input: {
    prompt: string;
    name: string;
    barRange: BarRange;
    newTakeOfClipId?: string;
    onNewTrack: boolean;
    providerId: MusicProviderId;
    /** Throws once the user has pressed Stop. */
    assertActive: () => void;
  },
  deps: ChatToolDeps,
) => Promise<Record<string, unknown>>;

/** The project was closed or replaced while the layer was being made. */
export class LayerProjectChangedError extends Error {}

export async function runAddLayer(
  toolInput: AddLayerInput,
  deps: ChatToolDeps,
  generateAlone: GenerateAlone,
): Promise<Record<string, unknown>> {
  const providers = await window.composer.settings.getMusicProvider();
  const services = musicProvidersFor(providers, "addLayer");
  if (services.length === 0) {
    return { ok: false, error: missingMusicProviderMessage("addLayer") };
  }

  const projectGeneration = deps.getProjectGeneration();
  // Includes a part added earlier in the same turn, which is still staged.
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
  const [service, ...others] = services.filter((id) => canWritePart(id, { part: input.part, isSung }));
  if (!service) {
    return {
      ok: false,
      error: `Mureka can't write this part, and only Google Lyria could. ${isSung ? "Mureka adds instruments here, no voices." : "Mureka writes drums, percussion, bass, guitar, keys, strings, synths, brass, woodwinds and effects, so name one of those if it fits."} A Gemini key for Lyria goes under Settings → API keys.`,
    };
  }
  // The service must not hear the take it is replacing, or it would play along with it.
  const project = takeSource ? withoutClip(current, takeSource.id) : current;
  const chosen = takeSource ? takeBarRange(takeSource, project) : input.barRange;
  if (!chosen) return BARS_NOT_NAMED;
  const barRange = {
    startBar: chosen.startBar,
    endBar: Math.min(chosen.endBar, project.lengthBars),
  };
  const problem = layerSectionProblem(project, barRange);
  if (problem) return { ok: false, error: problem };
  // A shorter section is repeated, and the voice would sing on past its end.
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
  const stem = splittableStem(input.part, { tracks: tracks.mixed, otherParts: input.otherParts });

  const writeWith = (providerId: MusicProviderId) => invokeMusicAddLayer<LayerMix, Record<string, unknown>>(
    {
      providerId,
      description: input.prompt,
      part: input.part,
      otherParts: input.otherParts,
      ...(isSung && { voice: { lyrics: input.lyrics } }),
      tempoBpm: project.tempo,
      ...(stem && providerId === "lyria" && { canSplit: true }),
    },
    () => mixLayerSection(project, barRange),
    async ({ mix, result }, assertActive) => {
      const wasSplit = !result.layer;
      const layer = result.layer ?? (await takeLayerOut(mix, result, stem));
      try {
        return {
          ...(await placeLayer({
            input,
            isSung,
            deps,
            providerId,
            projectGeneration,
            project,
            takeSource,
            barRange,
            mix,
            result: { ...result, layer },
            wasSplit,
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
          `${MUSIC_PROVIDER_NAMES[providerId]} made the layer, but Composer could not add it. The requests may still be billed, so ask the user before trying again.${reason}`,
          { mayBeCharged: true },
        );
      }
    },
  );

  // Lets Stop reach the moment between the two services, when neither has a request running.
  const requestId = crypto.randomUUID();
  const assertActive = () => {
    if (!isMusicRequestTracked(requestId)) throw new MusicCancelledError();
  };
  return invokeTrackedMusicRequest(requestId, async () => {
    let refusal: MusicGenerationError;
    try {
      return await writeWith(service);
    } catch (error) {
      if (isSung || service !== "lyria" || !(error instanceof MusicGenerationError && error.refused)) throw error;
      refusal = error;
    }

    /** Nothing is paid for a project that is gone, or after Stop. */
    const assertWanted = () => {
      if (deps.getProjectGeneration() !== projectGeneration) throw new LayerProjectChangedError();
      assertActive();
    };
    // Mureka goes first, because it hears the song and costs less than Lyria would have.
    if (others.includes("mureka")) {
      assertWanted();
      try {
        const layer = await writeWith("mureka");
        return {
          ...layer,
          note: `${String(layer.note)} Mureka made this, because Lyria could not: ${refusal.message} Mureka heard the song too. Tell the user which service made it and why.`,
        };
      } catch (error) {
        if (!(error instanceof MusicGenerationError) || error.mayBeCharged) throw error;
        refusal = new MusicGenerationError(
          `${refusal.message} Mureka could not make it either. ${error.message}`,
          { refused: true },
        );
      }
    }
    if (layerStem(input.part) === "Drums" && providers.configuredProviderIds.includes("elevenlabs")) {
      assertWanted();
      return writeDrumsAlone({ input, barRange, refusal: refusal.message, assertActive }, deps, generateAlone);
    }
    throw refusal;
  });
}

/** Drums only have to match the tempo, so a service that can't hear the song can write them too. */
async function writeDrumsAlone(
  { input, barRange, refusal, assertActive }: {
    input: AddLayerInput;
    barRange: BarRange;
    refusal: string;
    assertActive: () => void;
  },
  deps: ChatToolDeps,
  generateAlone: GenerateAlone,
): Promise<Record<string, unknown>> {
  const drums = await generateAlone(
    {
      prompt: `Solo ${input.part}, with no other instruments: ${input.prompt}`,
      name: input.part,
      barRange,
      newTakeOfClipId: input.newTakeOfClipId,
      onNewTrack: true,
      providerId: "elevenlabs",
      assertActive,
    },
    deps,
  );
  if (typeof drums.message === "string") {
    return { ...drums, message: `${refusal} ElevenLabs could not make it either. ${drums.message}` };
  }
  // Stopped, or the clip for the new take is gone.
  if (!drums.madeWith) return drums;
  return {
    ...drums,
    tool: "addLayer",
    note: `${String(drums.note)} ElevenLabs made this, because Lyria could not: ${refusal} ElevenLabs only knew the tempo and did not hear the song. Tell the user both, and ask them to listen to how it fits.`,
  };
}

/** For a part that Google blocked only on its own. Costs nothing more. */
async function takeLayerOut(
  mix: LayerMix,
  { arrangement }: MusicLayerResult,
  stem: LayerStem | null,
): Promise<Uint8Array> {
  try {
    if (!stem || !arrangement) throw new Error("It can't be told from the other instruments.");
    return await splitLayer({ mix: mix.wav, arrangement, stem });
  } catch (error) {
    if (isMusicCancelledError(error)) throw error;
    const reason = error instanceof Error ? ` ${error.message}` : "";
    throw new MusicGenerationError(
      `Google would not return the new part on its own, and Composer could not take it out of Lyria's version of the song.${reason} That version is paid for.`,
      { refused: true },
    );
  }
}

async function placeLayer({
  input,
  isSung,
  deps,
  providerId,
  projectGeneration,
  project,
  takeSource,
  barRange,
  mix,
  result,
  wasSplit,
  assertActive,
}: {
  input: AddLayerInput;
  isSung: boolean;
  deps: ChatToolDeps;
  providerId: MusicProviderId;
  /** From before the request, to notice a project switch while it ran. */
  projectGeneration: number;
  project: Project;
  /** The clip this layer is a new take of, if any. */
  takeSource?: AudioClip;
  barRange: BarRange;
  mix: LayerMix;
  result: CompleteLayer;
  /** Composer took the layer out of the arrangement itself. */
  wasSplit: boolean;
  assertActive: () => void;
}): Promise<Record<string, unknown>> {
  const assertCanPlace = () => {
    assertActive();
    if (deps.getProjectGeneration() !== projectGeneration) {
      throw new LayerProjectChangedError();
    }
  };

  assertCanPlace();
  const { wav, timingConfirmed, missingSeconds, silentEndSeconds } = await cutLayerInWorker(
    mix,
    result,
  );
  assertCanPlace();
  const imported = await window.composer.files.importAudioData(
    `${providerId}-layer-${Date.now()}.wav`,
    wav,
    { projectGeneration },
  );

  try {
    assertCanPlace();
    const { clip, track } = buildLayer(input, project, barRange, imported, result);
    // A voice usually stops before the last bar does.
    const silentEnd = isSung
      ? undefined
      : describeSilentEnd(providerId, barRange, sectionSeconds(project, barRange), missingSeconds, silentEndSeconds);
    const notes = layerNotes({ timingConfirmed, silentEnd, wasSplit });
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
        madeWith: layerPrice({ providerId, wasSplit }),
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
    };
    const transaction = mergeIntoPreview(store, {
      takes: [take],
      activeTakeId: take.id,
    });
    deps.dispatch({ type: "START_PREVIEW", transaction });
    registerPendingPreviewAsset(imported.assetPath, projectGeneration);
    return {
      status: "audio-generated",
      tool: "addLayer",
      madeWith: layerPrice({ providerId, wasSplit }),
      barRange,
      targetTrack: track.name,
      // The user may ask for changes without selecting it.
      clipId: clip.id,
      lyrics: clipLyrics(clip),
      timingConfirmed,
      note: [
        "The layer is on its own new track, with Undo.",
        "The user's own audio was not changed.",
        ...notes,
      ].join(" "),
    };
  } catch (error) {
    await cleanupStagedAsset(imported.assetPath, projectGeneration);
    throw error;
  }
}

/** Saved with the clip. Includes the lyrics, so that a later take can sing them again. */
function clipPrompt({ prompt, lyrics }: AddLayerInput): string {
  return lyrics ? `${prompt}\n\nLyrics:\n${lyrics}` : prompt;
}

/** A rest of less than a bar is normal at the end of a part, unless the service's file is too short for it. */
function describeSilentEnd(
  providerId: MusicProviderId,
  { startBar, endBar }: BarRange,
  seconds: number,
  missingSeconds: number,
  silentEndSeconds: number,
): string | undefined {
  const silentBars = Math.floor((silentEndSeconds * (endBar - startBar)) / seconds + 0.01);
  if (silentBars >= 1) {
    return `The layer ends early: almost nothing can be heard in ${formatBars({ startBar: endBar - silentBars, endBar })}. Tell the user which bars, unless they asked for that, and offer to fill them.`;
  }
  return missingSeconds > MAX_UNREPORTED_GAP_SECONDS
    ? `${MUSIC_PROVIDER_NAMES[providerId]} stopped early, so the last ${missingSeconds.toFixed(1)} seconds of the layer are silent. Tell the user.`
    : undefined;
}

function layerNotes({ timingConfirmed, silentEnd, wasSplit }: {
  timingConfirmed: boolean;
  silentEnd: string | undefined;
  wasSplit: boolean;
}): string[] {
  return [
    ...(wasSplit
      ? ["Google would not return this part on its own, so Composer took it out of Lyria's version of the song, on this computer and for free. Tell the user in a few words."]
      : []),
    "Other parts can occasionally leak into a layer. Suggest listening to it on its own.",
    ...(timingConfirmed
      ? []
      : [
          "Composer could not check this layer's timing. Tell the user it may be slightly early or late and need nudging.",
        ]),
    ...(silentEnd ? [silentEnd] : []),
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
  result: CompleteLayer,
): Promise<CutLayer> {
  const decode = (audio: Uint8Array) => decodeChannels(audio.slice().buffer as ArrayBuffer);
  const [layer, arrangement] = await Promise.all([
    decode(result.layer),
    result.arrangement && decode(result.arrangement),
  ]);
  const input: CutLayerInput = {
    mix: mix.channels,
    arrangement,
    layer,
    sampleRate: LYRIA_SAMPLE_RATE,
    length: mix.sectionLength,
  };
  return runWorker(
    new Worker(new URL("../music/cut-layer.worker.ts", import.meta.url), {
      type: "module",
    }),
    input,
    [...input.mix, ...(arrangement ?? []), ...input.layer].map(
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
  const name = shortName(input.part);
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
