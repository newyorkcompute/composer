import { LYRIA_MAX_UPLOAD_MS, LYRIA_MIN_UPLOAD_MS } from "@composer/ai-music/lyria-limits";
import { MusicGenerationError } from "@composer/ai-music/errors";
import { isTrackAudible } from "@/lib/audio/track-audible";
import { encodeWavFromChannels } from "@/lib/audio/encode-wav";
import { SPLICE_AI_REFUSAL } from "@composer/desktop/shared/splice";
import type { BarRange, Project, Track } from "@composer/song";
import {
  bounceSection,
  hasSpliceAudio,
  isSilent,
  sectionFilter,
  sectionSeconds,
} from "./bounce-section";
import { LYRIA_SAMPLE_RATE } from "./decode-asset-channels";

/** Lyria follows a recording this long well. Shorter selections are repeated. */
export const MIN_MIX_SECONDS = 15;
const VOCAL_NAME =
  /\b(vocals?|vox|voices?|a ?capp?ella|lyrics|sing(er|ing)|rap)\b/i;
/** The name of a recording from the chat, not of an instrument such as "Synth hum". */
const HUM_NAME = /^\s*hum(ming)?\s*$/i;

export interface LayerMix {
  wav: Uint8Array;
  channels: Float32Array[];
  durationMs: number;
  /** Samples in one pass of the selected bars. */
  sectionLength: number;
}

/** Also finds the word in names like "lead_vocal-01" and "LeadVocals". */
export function isVocalName(name: string): boolean {
  const words = name
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[^a-zA-Z]+/g, " ");
  return VOCAL_NAME.test(words) || HUM_NAME.test(words);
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
      isTrackAudible(track, project) && track.clips.some(playsInSection),
  );
  const isVocal = (track: Track) =>
    track.kind === "audio" &&
    [track, ...track.clips.filter(playsInSection)].some(({ name }) => isVocalName(name));
  // A voice in earlier bars can still echo in these.
  const withoutVoice = (track: Track): Track =>
    track.kind === "audio"
      ? { ...track, clips: track.clips.filter(({ name }) => !isVocalName(name)) }
      : track;
  return {
    mixed: heard.filter((track) => !isVocal(track)).map(withoutVoice),
    vocals: heard.filter(isVocal),
  };
}

/** Why the selected bars cannot be sent, or null when they can. */
export function layerSectionProblem(
  project: Project,
  barRange: BarRange,
): string | null {
  const seconds = sectionSeconds(project, barRange);
  if (seconds <= 0) return "There are no such bars in the song. Pass bars that the new layer should fit.";
  const { mixed } = layerTracks(project, barRange);
  if (hasSpliceAudio(project, mixed, barRange)) return SPLICE_AI_REFUSAL;
  if (mixed.length === 0) {
    return "Nothing but muted or vocal tracks is playing in these bars. Use generateAudio to start from scratch.";
  }
  if (seconds * 1000 > LYRIA_MAX_UPLOAD_MS) {
    return `A layer can be up to ${LYRIA_MAX_UPLOAD_MS / 60_000} minutes long. Pass fewer bars.`;
  }
  return null;
}

/** Mixes what the user hears in the selected bars, without vocal tracks. */
export async function mixLayerSection(
  project: Project,
  barRange: BarRange,
): Promise<LayerMix> {
  const { mixed } = layerTracks(project, barRange);
  // Exactly the tracks the user was shown.
  const section = await bounceSection(
    project,
    mixed,
    barRange,
    LYRIA_SAMPLE_RATE,
  );
  if (isSilent(section)) {
    throw new MusicGenerationError(
      "These bars are silent. Use generateAudio to start from scratch.",
    );
  }
  const seconds = sectionSeconds(project, barRange);
  const sectionLength = section[0]!.length;
  const repeats = Math.ceil(
    Math.max(MIN_MIX_SECONDS, LYRIA_MIN_UPLOAD_MS / 1000) / seconds,
  );
  const channels = section.map((channel) => {
    const repeated = new Float32Array(sectionLength * Math.max(1, repeats));
    for (let at = 0; at < repeated.length; at += sectionLength) {
      repeated.set(channel, at);
    }
    return repeated;
  });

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
