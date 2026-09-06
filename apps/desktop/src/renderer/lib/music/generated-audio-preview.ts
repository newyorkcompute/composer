import { loadAudioDurationBeats } from "@/lib/editor/drop-import-audio";
import { fitClipWithinProject } from "@/lib/editor/clip-edit";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import {
  createClipId,
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  type AudioClip,
  type BarRange,
  type PreviewTake,
  type ProjectPatch,
} from "@/lib/project";
import { mergeIntoPreview } from "@/lib/project/preview-transaction";
import {
  assembleClipGenerationMetadata,
} from "@composer/desktop/shared/music-generation-provenance";
import type { CompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import type { ImportedAudioFile } from "../../../shared/ipc";
import {
  buildGenerationSuccessMetadata,
} from "@/lib/music/audio-generation-preview";
import { registerPendingPreviewAsset } from "@/lib/music/pending-preview-assets";

export interface PlaceGeneratedAudioPreviewInput {
  imported: ImportedAudioFile;
  clipName: string;
  userPrompt: string;
  providerPrompt?: string;
  compositionPlan?: CompositionPlan;
  musicLengthMs: number;
  barRange: BarRange;
  maxDurationBeats?: number;
  trackId?: string;
  description: string;
  commitOnlyPatches?: readonly ProjectPatch[];
}

/**
 * Places freshly generated audio as a preview clip on an audio track
 * (creating one when needed) and registers the staged asset for cleanup
 * if the user rejects the preview.
 */
export async function placeGeneratedAudioPreview(
  input: PlaceGeneratedAudioPreviewInput,
  deps: ChatToolDeps,
): Promise<{ trackName: string; clip: AudioClip }> {
  const store = deps.getStore();
  const project = store.committed;

  const durationBeats = await loadAudioDurationBeats(
    input.imported.url,
    project.tempo,
  );

  const requestedTrack = input.trackId
    ? project.tracks.find(
        (track) => track.id === input.trackId && track.kind === "audio",
      )
    : undefined;
  const selectedAudioTrack = project.selection.trackIds
    .map((id) => project.tracks.find((track) => track.id === id))
    .find((track) => track?.kind === "audio");
  const targetTrack = requestedTrack ?? selectedAudioTrack;

  const startBeat =
    input.barRange.startBar * project.timeSignature.beatsPerBar;
  const fitted = fitClipWithinProject(
    startBeat,
    Math.min(durationBeats, input.maxDurationBeats ?? durationBeats),
    project.lengthBars,
    project.timeSignature.beatsPerBar,
  );
  if (!fitted) {
    throw new Error("Generated audio does not fit in the project timeline.");
  }

  const patches: ProjectPatch[] = [];
  let trackId = targetTrack?.id;
  let trackName = targetTrack?.name ?? "";
  if (!trackId) {
    const track = createEmptyAudioTrack(input.clipName);
    trackId = track.id;
    trackName = `${track.name} (new track)`;
    patches.push({ type: "addAudioTrack", track });
  }

  const generationMetadata = assembleClipGenerationMetadata({
    userPrompt: input.userPrompt,
    barRange: input.barRange,
    musicLengthMs: input.musicLengthMs,
    success: buildGenerationSuccessMetadata({
      imported: input.imported,
      providerPrompt: input.providerPrompt,
      compositionPlan: input.compositionPlan,
    }),
    providerPrompt: input.providerPrompt,
    compositionPlan: input.compositionPlan,
  });

  const clip: AudioClip = {
    id: createClipId("audio-ai"),
    trackId,
    name: input.clipName,
    startBeat: fitted.startBeat,
    durationBeats: fitted.durationBeats,
    assetPath: input.imported.assetPath,
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    generationMetadata,
  };
  patches.push({ type: "addAudioClip", trackId, clip });

  const take: PreviewTake = {
    id: `take-audio-${clip.id}`,
    name: clip.name,
    description: input.description,
    patches,
    commitOnlyPatches: input.commitOnlyPatches,
  };
  const transaction = mergeIntoPreview(store, {
    takes: [take],
    activeTakeId: take.id,
  });
  deps.dispatch({ type: "START_PREVIEW", transaction });
  registerPendingPreviewAsset(input.imported.assetPath, deps.getProjectGeneration());

  return { trackName, clip };
}
