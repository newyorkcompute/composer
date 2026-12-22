import {
  LYRIA_MAX_UPLOAD_MS,
  LYRIA_MIN_UPLOAD_MS,
} from "@composer/desktop/shared/music-provider";
import { MusicGenerationError } from "@composer/desktop/shared/music-generation-failure";
import { bounceProjectToWav } from "@/lib/audio/bounce-engine";
import { isTrackAudible } from "@/lib/audio/track-audible";
import { encodeWavFromChannels } from "@/lib/audio/encode-wav";
import type { BarRange, Project, Track } from "@/lib/project";
import { decodeChannels, LYRIA_SAMPLE_RATE } from "./decode-asset-channels";

/** Lyria follows a recording this long well. Shorter selections are repeated. */
const MIN_MIX_SECONDS = 15;
const VOCAL_NAME =
  /\b(vocals?|vox|voices?|a ?capp?ella|lyrics|sing(er|ing)|rap)\b/i;

export interface LayerMix {
  wav: Uint8Array;
  channels: Float32Array[];
  durationMs: number;
  /** Samples in one pass of the selected bars. */
  sectionLength: number;
}

/** Also finds the word in names like "lead_vocal-01" and "LeadVocals". */
function isVocalName(name: string): boolean {
  const words = name
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[^a-zA-Z]+/g, " ");
  return VOCAL_NAME.test(words);
}

export interface LayerTracks {
  mixed: readonly Track[];
  /** Audible, but not uploaded: Lyria refuses singing and speech. */
  vocals: readonly Track[];
}

/** What the user hears in the selected bars, split by what gets uploaded. */
export function layerTracks(project: Project, barRange: BarRange): LayerTracks {
  const playsInSection = sectionFilter(project, barRange);
  const heard = project.tracks.filter(
    (track) =>
      isTrackAudible(track, project.tracks) && track.clips.some(playsInSection),
  );
  const isVocal = (track: Track) =>
    track.kind === "audio" &&
    [track, ...track.clips].some(({ name }) => isVocalName(name));
  return {
    mixed: heard.filter((track) => !isVocal(track)),
    vocals: heard.filter(isVocal),
  };
}

function sectionFilter(project: Project, barRange: BarRange) {
  const { beatsPerBar } = project.timeSignature;
  return (clip: { startBeat: number; durationBeats: number }) =>
    clip.startBeat < barRange.endBar * beatsPerBar &&
    clip.startBeat + clip.durationBeats > barRange.startBar * beatsPerBar;
}

export function layerSectionSeconds(
  project: Project,
  barRange: BarRange,
): number {
  const beats =
    (barRange.endBar - barRange.startBar) * project.timeSignature.beatsPerBar;
  return (beats * 60) / project.tempo;
}

/** Why the selected bars cannot be sent, or null when they can. */
export function layerSectionProblem(
  project: Project,
  barRange: BarRange,
): string | null {
  const seconds = layerSectionSeconds(project, barRange);
  if (seconds <= 0) return "Select the bars the new layer should fit.";
  if (layerTracks(project, barRange).mixed.length === 0) {
    return "Nothing but muted or vocal tracks is playing in the selected bars. Use generateAudio to start from scratch.";
  }
  if (seconds * 1000 > LYRIA_MAX_UPLOAD_MS) {
    return `Select up to ${LYRIA_MAX_UPLOAD_MS / 60_000} minutes of the song.`;
  }
  return null;
}

/** Mixes what the user hears in the selected bars, without vocal tracks. */
export async function mixLayerSection(
  project: Project,
  barRange: BarRange,
): Promise<LayerMix> {
  const { mixed } = layerTracks(project, barRange);
  const bounce = await bounceProjectToWav(
    {
      ...project,
      lengthBars: barRange.endBar,
      // Exactly the tracks the user was shown, whatever is muted or soloed.
      tracks: mixed.map((track) => ({ ...track, mute: false, solo: false })),
    },
    { sampleRate: LYRIA_SAMPLE_RATE },
  );
  const playsInSection = sectionFilter(project, barRange);
  const missingAssets = new Set(bounce.missingAssets);
  const isMissing = mixed.some(
    (track) =>
      track.kind === "audio" &&
      track.clips.some(
        (clip) =>
          playsInSection(clip) && missingAssets.has(clip.assetPath),
      ),
  );
  if (isMissing) {
    throw new MusicGenerationError(
      "Some audio in these bars is missing, so Lyria would not hear the whole section. Nothing was sent.",
    );
  }

  const song = await decodeChannels(bounce.wav.buffer as ArrayBuffer);
  const seconds = layerSectionSeconds(project, barRange);
  const sectionLength = Math.round(seconds * LYRIA_SAMPLE_RATE);
  const start = Math.round(
    layerSectionSeconds(project, { startBar: 0, endBar: barRange.startBar }) *
      LYRIA_SAMPLE_RATE,
  );
  const repeats = Math.ceil(
    Math.max(MIN_MIX_SECONDS, LYRIA_MIN_UPLOAD_MS / 1000) / seconds,
  );
  const channels = song.map((channel) => {
    const section = channel.subarray(start, start + sectionLength);
    const repeated = new Float32Array(sectionLength * Math.max(1, repeats));
    for (let at = 0; at < repeated.length; at += sectionLength) {
      repeated.set(section, at);
    }
    return repeated;
  });
  if (channels.every((channel) => channel.every((sample) => sample === 0))) {
    throw new MusicGenerationError(
      "The selected bars are silent. Use generateAudio to start from scratch.",
    );
  }

  return {
    wav: encodeWavFromChannels({
      sampleRate: LYRIA_SAMPLE_RATE,
      numberOfChannels: channels.length,
      channelData: channels,
    }),
    channels,
    durationMs: Math.round((channels[0]!.length * 1000) / LYRIA_SAMPLE_RATE),
    sectionLength,
  };
}
