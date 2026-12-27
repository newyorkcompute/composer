import { barBeats } from "@composer/song/time-signature";
import type { MusicStemSeparationSuccess } from "../../../shared/music-stem-separation-schema";
import {
  assembleClipGenerationMetadata,
  ELEVENLABS_STEM_SEPARATION_OUTPUT_FORMAT,
  parseMusicGenerationSuccessMetadata,
  type MusicGenerationSuccessMetadata,
} from "@composer/song/music-generation-provenance";
import {
  createClipId,
  createEmptyAudioTrack,
  createTrackId,
  DEFAULT_AUDIO_CLIP_FIELDS,
  normalizeTrackName,
  type AudioClip,
  type Project,
  type ProjectPatch,
  type TrackId,
} from "@composer/song";

export interface AudioStemSeparationPreviewResult {
  patches: readonly ProjectPatch[];
  stemTrackIds: readonly TrackId[];
  stagedAssetPaths: readonly string[];
}

function beatsToBarRange(
  startBeat: number,
  durationBeats: number,
  beatsPerBar: number,
): { startBar: number; endBar: number } {
  const startBar = Math.floor(startBeat / beatsPerBar);
  const endBeat = startBeat + durationBeats;
  const endBar = Math.max(startBar + 1, Math.ceil(endBeat / beatsPerBar));
  return { startBar, endBar };
}

function beatsToMilliseconds(beats: number, tempoBpm: number): number {
  return Math.round((beats * 60_000) / tempoBpm);
}

function buildStemTrackName(sourceTrackName: string, stemLabel: string): string {
  const normalizedStem = stemLabel.trim().slice(0, 40);
  const candidate = normalizeTrackName(`${sourceTrackName} · ${normalizedStem}`);
  return candidate ?? normalizedStem.slice(0, 80);
}

function buildStemClipName(sourceClipName: string, stemLabel: string): string {
  const normalizedStem = stemLabel.trim().slice(0, 40);
  const combined = `${sourceClipName} · ${normalizedStem}`.trim();
  return combined.slice(0, 120);
}

function buildStemGenerationSuccess(input: {
  stemLabel: string;
  clientRequestId: string;
  providerRequestId?: string;
  sourceProviderSongId?: string;
}): MusicGenerationSuccessMetadata {
  return parseMusicGenerationSuccessMetadata({
    clientRequestId: input.clientRequestId,
    generationMode: "stemSeparation",
    stemLabel: input.stemLabel,
    ...(input.providerRequestId
      ? { providerRequestId: input.providerRequestId }
      : {}),
    ...(input.sourceProviderSongId
      ? { sourceProviderSongId: input.sourceProviderSongId }
      : {}),
  });
}

export function buildAudioStemSeparationPreviewResult(input: {
  project: Project;
  sourceClip: AudioClip;
  separation: MusicStemSeparationSuccess;
  splitBy: "computer" | "elevenlabs";
  clientRequestId: string;
  generatedAt?: string;
}): AudioStemSeparationPreviewResult {
  const sourceTrack = input.project.tracks.find(
    (track) => track.id === input.sourceClip.trackId && track.kind === "audio",
  );
  if (!sourceTrack) {
    throw new Error("The source audio track is no longer available.");
  }

  const barRange = beatsToBarRange(
    input.sourceClip.startBeat,
    input.sourceClip.durationBeats,
    barBeats(input.project.timeSignature),
  );
  const musicLengthMs = beatsToMilliseconds(
    input.sourceClip.durationBeats,
    input.project.tempo,
  );
  const sourceProviderSongId =
    input.sourceClip.generationMetadata?.providerSongId;
  const elevenLabsMetadata = (stemLabel: string) => {
    const metadata = assembleClipGenerationMetadata({
      userPrompt: `Stem: ${stemLabel}`,
      barRange,
      musicLengthMs,
      generatedAt: input.generatedAt,
      success: buildStemGenerationSuccess({
        stemLabel,
        clientRequestId: input.clientRequestId,
        providerRequestId: input.separation.providerRequestId,
        sourceProviderSongId,
      }),
      sourceClipId: input.sourceClip.id,
    });
    return metadata.provider === "elevenlabs"
      ? { ...metadata, outputFormat: ELEVENLABS_STEM_SEPARATION_OUTPUT_FORMAT }
      : metadata;
  };
  const patches: ProjectPatch[] = [
    {
      type: "setTrackMute",
      trackId: sourceTrack.id,
      mute: true,
    },
  ];
  const stemTrackIds: TrackId[] = [];
  const stagedAssetPaths: string[] = [];

  for (const stem of input.separation.stems) {
    const trackId = createTrackId("trk-stem");
    const trackName = buildStemTrackName(sourceTrack.name, stem.stemLabel);
    const clipId = createClipId("clip-stem");
    const clip: AudioClip = {
      id: clipId,
      trackId,
      name: buildStemClipName(input.sourceClip.name, stem.stemLabel),
      startBeat: input.sourceClip.startBeat,
      durationBeats: input.sourceClip.durationBeats,
      sourceOffsetBeats: input.sourceClip.sourceOffsetBeats ?? 0,
      reversedFromBeats: input.sourceClip.reversedFromBeats,
      pitchSemitones: input.sourceClip.pitchSemitones,
      timing: input.sourceClip.timing,
      // Stems have the source's length and timing, so they must play like it.
      alignment: input.sourceClip.alignment,
      loopLengthBeats: input.sourceClip.loopLengthBeats,
      gain: input.sourceClip.gain ?? DEFAULT_AUDIO_CLIP_FIELDS.gain,
      // As loud as the take they were split from.
      take: input.sourceClip.take && {
        number: 1,
        gain: input.sourceClip.take.gain,
        shiftBeats: 0,
      },
      fadeInBeats: input.sourceClip.fadeInBeats ?? DEFAULT_AUDIO_CLIP_FIELDS.fadeInBeats,
      fadeOutBeats:
        input.sourceClip.fadeOutBeats ?? DEFAULT_AUDIO_CLIP_FIELDS.fadeOutBeats,
      fadeInOffsetBeats:
        input.sourceClip.fadeInOffsetBeats ??
        DEFAULT_AUDIO_CLIP_FIELDS.fadeInOffsetBeats,
      fadeOutOffsetBeats:
        input.sourceClip.fadeOutOffsetBeats ??
        DEFAULT_AUDIO_CLIP_FIELDS.fadeOutOffsetBeats,
      fadeOutAnchorBeats:
        input.sourceClip.fadeOutAnchorBeats ??
        DEFAULT_AUDIO_CLIP_FIELDS.fadeOutAnchorBeats,
      locked: false,
      assetPath: stem.assetPath,
      // Splitting on the computer makes nothing new, so there is no service to credit.
      generationMetadata:
        input.splitBy === "elevenlabs" ? elevenLabsMetadata(stem.stemLabel) : undefined,
    };

    patches.push({
      type: "addAudioTrack",
      track: { ...createEmptyAudioTrack(trackName), id: trackId },
    });
    patches.push({
      type: "addAudioClip",
      trackId,
      clip,
    });
    stemTrackIds.push(trackId);
    stagedAssetPaths.push(stem.assetPath);
  }

  return { patches, stemTrackIds, stagedAssetPaths };
}
