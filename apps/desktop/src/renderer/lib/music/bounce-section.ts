import { barBeats } from "@composer/desktop/shared/time-signature";
import { MusicGenerationError } from "@composer/desktop/shared/music-generation-failure";
import { bounceProjectToWav } from "@/lib/audio/bounce-engine";
import type { BarRange, Project, Track } from "@/lib/project";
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

/**
 * Renders exactly the given tracks over the bars, whatever is muted or soloed.
 * Every channel is exactly as long as the bars.
 */
export async function bounceSection(
  project: Project,
  tracks: readonly Track[],
  barRange: BarRange,
  sampleRate: number,
): Promise<Float32Array[]> {
  const bounce = await bounceProjectToWav(
    {
      ...project,
      lengthBars: barRange.endBar,
      tracks: tracks.map((track) => ({ ...track, mute: false, solo: false })),
    },
    { sampleRate: LYRIA_SAMPLE_RATE },
  );
  const playsInSection = sectionFilter(project, barRange);
  const missingAssets = new Set(bounce.missingAssets);
  const isMissing = tracks.some(
    (track) =>
      track.kind === "audio" &&
      track.clips.some(
        (clip) => playsInSection(clip) && missingAssets.has(clip.assetPath),
      ),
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
