import type { MidiTrack, TrackSample } from "@composer/song";
import { resolveTrackInstrumentId, type InstrumentId } from "@composer/song/instruments";

/** What plays the notes of a track, unless a plugin does. */
export interface TrackInstrument {
  instrumentId: InstrumentId;
  /** As on the track. */
  samples?: readonly TrackSample[];
}

export function trackInstrument(track: MidiTrack): TrackInstrument {
  return { instrumentId: resolveTrackInstrumentId(track), samples: track.samples };
}

/** Equal for tracks that can carry on with the same instrument. */
export function trackInstrumentKey({ instrumentId, samples = [] }: TrackInstrument): string {
  return JSON.stringify([
    instrumentId,
    samples.map(({ assetPath, pitch, part }) => [assetPath, pitch, part]),
  ]);
}
