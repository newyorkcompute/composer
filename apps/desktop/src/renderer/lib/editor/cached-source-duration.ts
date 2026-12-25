import type { AudioClip } from "@composer/song";
import { waveformCache } from "@/lib/audio/waveform-cache";
import { audioSourceDurationBeats } from "./audio-clip-edit";

/** How long a clip's audio file is at this tempo, or null until its waveform has loaded. */
export function cachedSourceDurationBeats(clip: AudioClip, tempoBpm: number): number | null {
  const waveform = waveformCache.getStatus(clip.assetPath);
  if (waveform.state !== "ready") return null;
  return audioSourceDurationBeats(waveform.entry.durationSeconds, tempoBpm, clip.alignment);
}
