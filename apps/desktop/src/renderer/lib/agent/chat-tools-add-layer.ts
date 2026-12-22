import type { MusicLayerResult } from "@composer/desktop/shared/music-layer-schema";
import {
  analyzeGridDurationDrift,
  buildAudioClipAlignment,
} from "@composer/desktop/shared/audio-clip-alignment";
import { assembleClipGenerationMetadata } from "@composer/desktop/shared/music-generation-provenance";
import { MUSIC_PROVIDER_CAPABILITIES } from "@composer/desktop/shared/music-provider";
import type { ImportedAudioFile } from "../../../shared/ipc";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { fitClipWithinProject } from "@/lib/editor/clip-edit";
import type { CutLayer, CutLayerInput } from "@/lib/music/cut-layer";
import {
  decodeChannels,
  LYRIA_SAMPLE_RATE,
} from "@/lib/music/decode-asset-channels";
import {
  isVocalTrack,
  layerSectionProblem,
  mixLayerSection,
  type LayerMix,
} from "@/lib/music/layer-mix";
import { invokeMusicAddLayer } from "@/lib/music/music-ipc";
import { registerPendingPreviewAsset } from "@/lib/music/pending-preview-assets";
import { runWorker } from "@/lib/music/run-worker";
import {
  createClipId,
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  type AudioClip,
  type BarRange,
  type Project,
} from "@/lib/project";
import { mergeIntoPreview } from "@/lib/project/preview-transaction";

type AddLayerInput = {
  prompt: string;
  part: string;
  otherParts: string;
  barRange?: BarRange;
  confirmUploadCost?: boolean;
};

/** The project was closed or replaced while the layer was being made. */
export class LayerProjectChangedError extends Error {}

export async function runAddLayer(
  input: AddLayerInput,
  deps: ChatToolDeps,
): Promise<Record<string, unknown>> {
  const { activeProviderId } = await window.composer.settings.getMusicProvider();
  if (!MUSIC_PROVIDER_CAPABILITIES[activeProviderId].addLayer) {
    return {
      ok: false,
      error:
        "Only Google Lyria can write a layer that fits the selected bars. Use generateAudio, or ask the user to switch the music provider to Google Lyria.",
    };
  }

  const projectGeneration = deps.getProjectGeneration();
  const project = deps.getStore().committed;
  const selected = input.barRange ?? project.selection.barRange;
  if (!selected) {
    return { ok: false, error: "Select the bars the new layer should fit." };
  }
  const barRange = {
    startBar: selected.startBar,
    endBar: Math.min(selected.endBar, project.lengthBars),
  };
  const problem = layerSectionProblem(project, barRange);
  if (problem) return { ok: false, error: problem };

  const vocalTracks = project.tracks
    .filter((track) => !track.mute && isVocalTrack(track))
    .map(({ name }) => name);
  if (!input.confirmUploadCost) {
    return {
      status: "confirmation-required",
      requiresUpload: true,
      message: `Composer will upload a mix of bars ${barRange.startBar + 1}–${barRange.endBar} to Google and make two paid Lyria requests, about $0.20 in total. It takes about a minute.`,
      leftOutOfUpload: vocalTracks,
      note: "Tell the user this, including any tracks left out. If they agree, call addLayer again with confirmUploadCost:true.",
    };
  }

  let mix!: LayerMix;
  const result = await invokeMusicAddLayer(async () => {
    mix = await mixLayerSection(project, barRange);
    return {
      description: input.prompt,
      part: input.part,
      otherParts: input.otherParts,
      wav: mix.wav,
      durationMs: mix.durationMs,
      tempoBpm: project.tempo,
      confirmUploadCost: true,
    };
  });
  const assertSameProject = () => {
    if (deps.getProjectGeneration() !== projectGeneration) {
      throw new LayerProjectChangedError();
    }
  };
  assertSameProject();

  const { wav, timingConfirmed } = await cutLayerInWorker(mix, result);
  assertSameProject();
  const imported = await window.composer.files.importAudioData(
    `lyria-layer-${Date.now()}.wav`,
    wav,
    { projectGeneration },
  );

  try {
    assertSameProject();
    const { clip, track } = buildLayer(input, project, barRange, imported, result);
    const store = deps.getStore();
    const fitted = fitClipWithinProject(
      clip.startBeat,
      clip.durationBeats,
      store.committed.lengthBars,
      store.committed.timeSignature.beatsPerBar,
    );
    if (!fitted) {
      throw new Error("The bars this layer was made for are no longer in the project.");
    }
    const take = {
      id: `take-layer-${clip.id}`,
      name: clip.name,
      description: `Layer for bars ${barRange.startBar + 1}–${barRange.endBar}`,
      patches: [
        { type: "addAudioTrack" as const, track },
        {
          type: "addAudioClip" as const,
          trackId: track.id,
          clip: { ...clip, ...fitted },
        },
      ],
    };
    deps.dispatch({
      type: "START_PREVIEW",
      transaction: mergeIntoPreview(store, {
        autoApply: true,
        takes: [take],
        activeTakeId: take.id,
      }),
    });
    registerPendingPreviewAsset(imported.assetPath, projectGeneration);
    return {
      status: "audio-generated",
      tool: "addLayer",
      barRange,
      targetTrack: track.name,
      leftOutOfUpload: vocalTracks,
      timingConfirmed,
      note: [
        "The layer is on its own new track, with Undo. The user's own audio was not changed.",
        "Other parts can occasionally leak into a layer. Suggest listening to it on its own.",
        ...(timingConfirmed
          ? []
          : [
              "Composer could not check this layer's timing. Tell the user it may be slightly early or late and need nudging.",
            ]),
      ].join(" "),
    };
  } catch (error) {
    await window.composer.files
      .deleteStagedAsset(imported.assetPath, { projectGeneration })
      .catch(() => undefined);
    throw error;
  }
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
  const { beatsPerBar } = project.timeSignature;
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
      userPrompt: input.prompt,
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
