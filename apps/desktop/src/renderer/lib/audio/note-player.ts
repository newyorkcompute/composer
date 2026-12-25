import * as Tone from "tone";
import type { InstrumentId } from "@composer/song/instruments";
import { startPianoVoice, startSynthVoice, type NoteVoice, type VoiceContext } from "./note-voices";
import { loadPiano } from "./piano-samples";
import { SYNTH_PATCHES } from "./synth-patches";

/** Limits the load of dense MIDI. Past this, the oldest note gives way. */
export const MAX_NOTES_PER_TRACK = 32;

/** Fade, as a time constant, when a note is cut instead of let go. */
const CUT_SECONDS = 0.015;
/** A fade this many time constants long ends 60 dB down. */
const FADE_TIME_CONSTANTS = 7;

type PlayingNote = {
  pitch: number;
  held: boolean;
  startTime: number;
  voice: NoteVoice;
  /** Ends the note, apart from the voice's own envelope so neither disturbs the other. */
  fade: GainNode;
};

/** Where notes sound: a Tone node in live playback, one of the browser's own in an export. */
export type NoteDestination = (Tone.ToneAudioNode | AudioNode) & { context: VoiceContext };

export type PitchedInstrumentId = Exclude<InstrumentId, "drum-kit">;

/** Wait for the recordings an instrument needs. Until then its notes are silent. */
export async function loadInstruments(ids: Iterable<InstrumentId>): Promise<void> {
  if ([...ids].includes("piano")) await loadPiano();
}

/** Plays one track's notes, in live playback and in export. */
export class NotePlayer {
  /** Oldest first. */
  private readonly notes = new Set<PlayingNote>();

  constructor(
    private readonly instrumentId: PitchedInstrumentId,
    private readonly destination: NoteDestination,
  ) {}

  /** Start a note that lasts until {@link noteOff}. */
  noteOn(pitch: number, time: number, velocity: number): void {
    const voice = this.startVoice(pitch, time, velocity);
    if (!voice) return;
    const [oldest] = this.notes;
    if (oldest && this.notes.size >= MAX_NOTES_PER_TRACK) this.cut(oldest, time);

    const fade = this.destination.context.createGain();
    voice.output.connect(fade);
    Tone.connect(fade, this.destination);
    const note: PlayingNote = { pitch, held: true, startTime: time, voice, fade };
    this.notes.add(note);
    voice.sources[0]!.onended = () => {
      this.notes.delete(note);
      fade.disconnect();
    };
  }

  /** Let go of the longest-held note at a pitch. */
  noteOff(pitch: number, time: number): void {
    for (const note of this.notes) {
      if (!note.held || note.pitch !== pitch) continue;
      this.fadeOut(note, time, note.voice.releaseSeconds);
      return;
    }
  }

  /** Silence every note, including any scheduled just ahead. */
  stop(): void {
    const now = this.destination.context.currentTime;
    for (const note of this.notes) this.cut(note, now);
  }

  private startVoice(pitch: number, time: number, velocity: number): NoteVoice | null {
    // During an export, Tone's current context is still the live one.
    const { context } = this.destination;
    return this.instrumentId === "piano"
      ? startPianoVoice(context, pitch, time, velocity)
      : startSynthVoice(context, SYNTH_PATCHES[this.instrumentId], pitch, time, velocity);
  }

  private cut(note: PlayingNote, time: number): void {
    this.notes.delete(note);
    // A note still to come must not be heard at all.
    if (note.startTime > time) note.fade.disconnect();
    this.fadeOut(note, time, CUT_SECONDS);
  }

  private fadeOut(note: PlayingNote, time: number, seconds: number): void {
    note.held = false;
    note.fade.gain.cancelScheduledValues(time);
    note.fade.gain.setTargetAtTime(0, time, seconds);
    for (const source of note.voice.sources) source.stop(time + seconds * FADE_TIME_CONSTANTS);
  }
}
