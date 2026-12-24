import type * as Tone from "tone";
import { DrumKit } from "./drum-kit";
import type { InstrumentId } from "@composer/song/instruments";
import { NotePlayer } from "./note-player";

/** Where a track's notes sound: its instrument and the channel they feed. */
export interface TrackVoice {
  trackId: string;
  instrumentId: InstrumentId;
  destination: Tone.ToneAudioNode;
}

/** Owns the instruments behind MIDI tracks and routes each note to the right one. */
export class TrackSynths {
  private drums = new Map<string, DrumKit>();
  private pitched = new Map<string, NotePlayer>();

  /** Start a note. Drum hits ring out on their own; other notes last until released. */
  noteOn(voice: TrackVoice, pitch: number, time: number, velocity: number): void {
    const { trackId, instrumentId, destination } = voice;
    if (instrumentId === "drum-kit") {
      getOrCreate(this.drums, trackId, () => new DrumKit(destination)).hit(pitch, time, velocity);
    } else {
      getOrCreate(this.pitched, trackId, () => new NotePlayer(instrumentId, destination)).noteOn(
        pitch,
        time,
        velocity,
      );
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

function getOrCreate<T>(map: Map<string, T>, key: string, create: () => T): T {
  const existing = map.get(key);
  if (existing) return existing;
  const created = create();
  map.set(key, created);
  return created;
}
