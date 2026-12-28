import { getInstrument, resolveTrackInstrumentId } from "./instruments";
import type { MidiTrack, Track, TrackSample } from "./types";

/** One for each key. */
export const MAX_TRACK_SAMPLES = 128;

type SampledTrack = Pick<MidiTrack, "name" | "instrumentId" | "samples">;

/** Whether each key of the track has a sound of its own, as on a drum kit. */
export function hasDrumPads(track: SampledTrack): boolean {
  return getInstrument(resolveTrackInstrumentId(track)).isDrumKit;
}

/** The sample that plays every key of the track. A drum kit has one for each pad instead. */
export function sampleOnKeys(track: SampledTrack): TrackSample | undefined {
  return hasDrumPads(track) ? undefined : track.samples?.[0];
}

/** The samples of a drum kit, on the pads whose drums they replace. */
export function samplesOnPads(track: SampledTrack): readonly TrackSample[] {
  return hasDrumPads(track) ? (track.samples ?? []) : [];
}

/** The samples of the track once it has this one, in place of what played the same keys. */
export function withTrackSample(track: SampledTrack, sample: TrackSample): TrackSample[] {
  const others = samplesOnPads(track).filter(({ pitch }) => pitch !== sample.pitch);
  return [...others, sample].sort((a, b) => a.pitch - b.pitch);
}

/** What to call the sound of a track. */
export function trackInstrumentName(track: MidiTrack): string {
  return (
    track.plugin?.name ??
    sampleOnKeys(track)?.name ??
    getInstrument(resolveTrackInstrumentId(track)).label
  );
}

/** The audio files that a track plays its notes with. */
export function trackSampleAssetPaths(track: Track): string[] {
  return track.kind === "midi" ? (track.samples ?? []).map(({ assetPath }) => assetPath) : [];
}
