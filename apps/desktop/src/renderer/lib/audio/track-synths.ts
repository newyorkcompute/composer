import * as Tone from "tone";
import { DrumKit } from "./drum-kit";
import {
  getInstrument,
  POLY_SYNTH_MAX_POLYPHONY,
  polySynthOptionsForInstrument,
  type InstrumentId,
} from "./instruments";

/** Where a track's notes sound: its instrument and the channel they feed. */
export interface TrackVoice {
  trackId: string;
  instrumentId: InstrumentId;
  destination: Tone.ToneAudioNode;
}

/** Owns the synths behind MIDI tracks and routes each note to the right one. */
export class TrackSynths {
  private drums = new Map<string, DrumKit>();
  private poly = new Map<string, Tone.PolySynth>();

  /** Start a note. Drum hits ring out on their own; other notes last until released. */
  noteOn(voice: TrackVoice, pitch: number, time: number, velocity: number): void {
    if (getInstrument(voice.instrumentId).isDrumKit) {
      this.drumKit(voice).hit(pitch, time, velocity);
    } else {
      const note = Tone.Frequency(pitch, "midi").toNote();
      this.polySynth(voice).triggerAttack(note, time, velocity);
    }
  }

  releaseAll(): void {
    for (const synth of this.poly.values()) synth.releaseAll();
    for (const kit of this.drums.values()) kit.stop();
  }

  /** Cut a held note short. Drum hits ring out on their own, so only poly synths need it. */
  releaseNote(trackId: string, pitch: number, time: number): void {
    this.poly.get(trackId)?.triggerRelease(Tone.Frequency(pitch, "midi").toNote(), time);
  }

  /** Drop a track's synths, e.g. when it is removed or changes instrument. */
  disposeTrack(trackId: string): void {
    this.poly.get(trackId)?.dispose();
    this.poly.delete(trackId);
    this.drums.get(trackId)?.stop();
    this.drums.delete(trackId);
  }

  private polySynth({ trackId, instrumentId, destination }: TrackVoice): Tone.PolySynth {
    return getOrCreate(this.poly, trackId, () =>
      new Tone.PolySynth({
        voice: Tone.Synth,
        maxPolyphony: POLY_SYNTH_MAX_POLYPHONY,
        options: polySynthOptionsForInstrument(instrumentId) ?? {},
      }).connect(destination),
    );
  }

  private drumKit({ trackId, destination }: TrackVoice): DrumKit {
    return getOrCreate(this.drums, trackId, () => new DrumKit(destination));
  }
}

function getOrCreate<T>(map: Map<string, T>, key: string, create: () => T): T {
  const existing = map.get(key);
  if (existing) return existing;
  const created = create();
  map.set(key, created);
  return created;
}
