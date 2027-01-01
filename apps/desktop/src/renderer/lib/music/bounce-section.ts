import { barBeats } from "@composer/song/time-signature";
import { MusicGenerationError } from "@composer/ai-music/errors";
import { audioEngine } from "@/lib/audio/audio-engine";
import type { BarRange, Project, Track } from "@composer/song";
import { playedClips } from "@composer/song/take-pieces";
import { trackSampleAssetPaths } from "@composer/song/track-samples";
import { isSpliceAsset, SPLICE_AI_REFUSAL } from "@composer/desktop/shared/splice";
import { decodeChannels, LYRIA_SAMPLE_RATE } from "./decode-asset-channels";

/** Matches clips that sound anywhere in the bars. */
export function sectionFilter(project: Project, barRange: BarRange) {
  const beatsPerBar = barBeats(project.timeSignature);
  return (clip: { startBeat: number; durationBeats: number }) =>
    clip.startBeat < barRange.endBar * beatsPerBar &&
    clip.startBeat + clip.durationBeats > barRange.startBar * beatsPerBar;
}

export function sectionSeconds(project: Project, barRange: BarRange): number {
  const beats =
    (barRange.endBar - barRange.startBar) * barBeats(project.timeSignature);
  return (beats * 60) / project.tempo;
}

/** Every file that a track plays in the bars, as a clip or for its notes. */
function heardAssetPaths(track: Track, playsInSection: ReturnType<typeof sectionFilter>): string[] {
  return track.kind === "audio"
    ? playedClips(track.clips).filter(playsInSection).map(({ assetPath }) => assetPath)
    : track.clips.some(playsInSection)
      ? trackSampleAssetPaths(track)
      : [];
}

/** Splice's terms keep its sounds away from generative AI. */
export function hasSpliceAudio(
  project: Project,
  tracks: readonly Track[],
  barRange: BarRange,
): boolean {
  const playsInSection = sectionFilter(project, barRange);
  return tracks.some((track) => heardAssetPaths(track, playsInSection).some(isSpliceAsset));
}

/**
 * Renders audio to send to an AI model.
 * Renders exactly the given tracks over the bars, whatever is muted or soloed.
 * Every channel is exactly as long as the bars.
 */
export async function bounceSection(
  project: Project,
  tracks: readonly Track[],
  barRange: BarRange,
  sampleRate: number,
): Promise<Float32Array[]> {
  if (hasSpliceAudio(project, tracks, barRange)) {
    throw new MusicGenerationError(SPLICE_AI_REFUSAL);
  }
  const bounce = await audioEngine.exportSong(
    {
      ...project,
      lengthBars: barRange.endBar,
      tracks: tracks.map((track) => ({ ...track, mute: false, solo: false })),
    },
    { sampleRate: LYRIA_SAMPLE_RATE },
  );
  const playsInSection = sectionFilter(project, barRange);
  const missingAssets = new Set(bounce.missingAssets);
  const isMissing = tracks.some((track) =>
    heardAssetPaths(track, playsInSection).some((assetPath) => missingAssets.has(assetPath)),
  );
  if (isMissing) {
    throw new MusicGenerationError(
      "Some audio in these bars is missing, so the whole section would not be heard. Nothing was sent.",
    );
  }

  const song = await decodeChannels(bounce.wav.buffer as ArrayBuffer, sampleRate);
  const length = Math.round(sectionSeconds(project, barRange) * sampleRate);
  const start = Math.round(
    sectionSeconds(project, { startBar: 0, endBar: barRange.startBar }) *
      sampleRate,
  );
  return song.map((channel) => {
    const section = new Float32Array(length);
    section.set(channel.subarray(start, start + length));
    return section;
  });
}

export function isSilent(channels: readonly Float32Array[]): boolean {
  return channels.every((channel) => channel.every((sample) => sample === 0));
}
