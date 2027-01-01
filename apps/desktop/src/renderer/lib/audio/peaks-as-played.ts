import { mapFileBeatsToSeconds } from "@composer/desktop/shared/audio-clip-playback-timing";
import type { AudioClip } from "@composer/song";
import { isRetimed } from "@composer/song/clip-timing";
import { retimeWaveformPeaks, reverseWaveformPeaks, type WaveformPeaks } from "./waveform-peaks";

/** A file's waveform with the clip's moved hits, and turned around if the clip is reversed. */
export function peaksAsPlayed(
  peaks: WaveformPeaks,
  { alignment, reversedFromBeats, timing }: Pick<AudioClip, "alignment" | "reversedFromBeats" | "timing">,
  tempoBpm: number,
): WaveformPeaks {
  const timed = isRetimed(timing) ? retimeWaveformPeaks(peaks, timing) : peaks;
  return reversedFromBeats === undefined
    ? timed
    : reverseWaveformPeaks(timed, mapFileBeatsToSeconds(reversedFromBeats, tempoBpm, alignment));
}
