import * as Tone from "tone";
import {
  getInstrument,
  POLY_SYNTH_MAX_POLYPHONY,
  polySynthOptionsForInstrument,
  type InstrumentId,
} from "./instruments";

const HAT_PITCHES = new Set([42, 44, 46]);

/** Where a track's notes sound: its instrument and the channel they feed. */
export interface TrackVoice {
  trackId: string;
  instrumentId: InstrumentId;
  destination: Tone.ToneAudioNode;
}

/** Owns the synths behind MIDI tracks and routes each note to the right one. */
export class TrackSynths {
  private drums = new Map<string, Tone.MembraneSynth>();
  private hats = new Map<string, Tone.NoiseSynth>();
  private poly = new Map<string, Tone.PolySynth>();

  /**
   * Play a drum hit. Other instruments use `noteOn` and `releaseNote`, because a release
   * that PolySynth queues itself cannot be taken back when the note is edited.
   */
  playHit(
    voice: TrackVoice,
    pitch: number,
    duration: number,
    time: number,
    velocity: number,
  ): void {
    if (HAT_PITCHES.has(pitch)) {
      this.hatSynth(voice).triggerAttackRelease(duration, time, velocity);
    } else {
      const frequency = Tone.Frequency(pitch, "midi").toFrequency();
      this.drumSynth(voice).triggerAttackRelease(frequency, duration, time, velocity);
    }
  }

  noteOn(voice: TrackVoice, pitch: number, time: number, velocity: number): void {
    if (!getInstrument(voice.instrumentId).isDrumKit) {
      const note = Tone.Frequency(pitch, "midi").toNote();
      this.polySynth(voice).triggerAttack(note, time, velocity);
    } else if (HAT_PITCHES.has(pitch)) {
      this.hatSynth(voice).triggerAttack(time, velocity);
    } else {
      const frequency = Tone.Frequency(pitch, "midi").toFrequency();
      this.drumSynth(voice).triggerAttack(frequency, time, velocity);
    }
  }

  noteOff(voice: TrackVoice, pitch: number, time: number): void {
    if (!getInstrument(voice.instrumentId).isDrumKit) {
      this.polySynth(voice).triggerRelease(Tone.Frequency(pitch, "midi").toNote(), time);
    } else if (HAT_PITCHES.has(pitch)) {
      this.hatSynth(voice).triggerRelease(time);
    } else {
      this.drumSynth(voice).triggerRelease(time);
    }
  }

  releaseAll(): void {
    for (const synth of this.poly.values()) synth.releaseAll();
    for (const synth of this.drums.values()) synth.triggerRelease();
    for (const synth of this.hats.values()) synth.triggerRelease();
  }

  /** Cut a held note short. Drum hits decay on their own, so only poly synths need it. */
  releaseNote(trackId: string, pitch: number, time: number): void {
    this.poly.get(trackId)?.triggerRelease(Tone.Frequency(pitch, "midi").toNote(), time);
  }

  /** Drop a track's synths, e.g. when it is removed or changes instrument. */
  disposeTrack(trackId: string): void {
    for (const synths of [this.poly, this.drums, this.hats]) {
      synths.get(trackId)?.dispose();
      synths.delete(trackId);
    }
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

  private drumSynth({ trackId, destination }: TrackVoice): Tone.MembraneSynth {
    return getOrCreate(this.drums, trackId, () =>
      new Tone.MembraneSynth({
        pitchDecay: 0.02,
        octaves: 4,
        envelope: { attack: 0.001, decay: 0.2, sustain: 0, release: 0.1 },
      }).connect(destination),
    );
  }

  private hatSynth({ trackId, destination }: TrackVoice): Tone.NoiseSynth {
    return getOrCreate(this.hats, trackId, () =>
      new Tone.NoiseSynth({
        envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.02 },
      }).connect(destination),
    );
  }
}

function getOrCreate<T>(map: Map<string, T>, key: string, create: () => T): T {
  const existing = map.get(key);
  if (existing) return existing;
  const created = create();
  map.set(key, created);
  return created;
}
