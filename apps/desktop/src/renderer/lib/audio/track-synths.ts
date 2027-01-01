import { isDrumKitId } from "@composer/song/instruments";
import { getOrCreate } from "./get-or-create";
import { DrumKit } from "./drum-kit";
import { NotePlayer, type NoteDestination } from "./note-player";
import type { TrackInstrument } from "./track-instrument";

/** Where a track's notes sound: its instrument and the channel they feed. */
export interface TrackVoice extends TrackInstrument {
  trackId: string;
  destination: NoteDestination;
}

/** Owns the instruments behind MIDI tracks and routes each note to the right one. */
export class TrackSynths {
  private drums = new Map<string, DrumKit>();
  private pitched = new Map<string, NotePlayer>();

  /** Start a note. Drum hits ring out on their own; other notes last until released. */
  noteOn(voice: TrackVoice, pitch: number, time: number, velocity: number): void {
    const { trackId, instrumentId, samples, destination } = voice;
    if (isDrumKitId(instrumentId)) {
      getOrCreate(this.drums, trackId, () => new DrumKit(instrumentId, destination, samples)).hit(
        pitch,
        time,
        velocity,
      );
    } else {
      getOrCreate(
        this.pitched,
        trackId,
        () => new NotePlayer(instrumentId, destination, samples?.[0]),
      ).noteOn(pitch, time, velocity);
    }
  }

  /** Let go of a held note. Drum hits ring out on their own, so they ignore it. */
  releaseNote(trackId: string, pitch: number, time: number): void {
    this.pitched.get(trackId)?.noteOff(pitch, time);
  }

  stopAll(): void {
    for (const player of this.pitched.values()) player.stop();
    for (const kit of this.drums.values()) kit.stop();
  }

  /** Drop a track's instrument, e.g. when the track is removed or changes instrument. */
  disposeTrack(trackId: string): void {
    this.pitched.get(trackId)?.stop();
    this.pitched.delete(trackId);
    this.drums.get(trackId)?.stop();
    this.drums.delete(trackId);
  }
}
