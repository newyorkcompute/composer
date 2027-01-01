import { createNoteId, type Beat, type MidiNote } from "@composer/song";
import type { MidiKeyboards, MidiKeyEvent } from "./midi-keyboards";

type ActiveNote = {
  startBeat: Beat;
  velocity: number;
};

const MIN_NOTE_BEATS = 0.0625;

/** Turns key presses into notes placed where the song was heard at that moment. */
export class MidiInputRecorder {
  private readonly activeNotes = new Map<number, ActiveNote>();
  private notes: MidiNote[] = [];
  private unsubscribe: (() => void) | null = null;

  /** `getBeatAt` gives null while the song is not being heard. Keys moved then are ignored. */
  constructor(
    private readonly getBeatAt: (atMs: number, type: MidiKeyEvent["type"]) => Beat | null,
  ) {}

  start(keyboards: Pick<MidiKeyboards, "subscribe">): void {
    this.unsubscribe ??= keyboards.subscribe((event) => this.handleKey(event));
  }

  /** Stop, ending any held notes at `endBeat`. */
  finish(endBeat: Beat): MidiNote[] {
    for (const pitch of [...this.activeNotes.keys()]) this.endNote(pitch, endBeat);
    const recorded = this.notes;
    this.cancel();
    return recorded;
  }

  cancel(): void {
    this.activeNotes.clear();
    this.notes = [];
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  private handleKey({ type, pitch, velocity, atMs }: MidiKeyEvent): void {
    const beat = this.getBeatAt(atMs, type);
    if (beat === null) return;
    this.endNote(pitch, beat);
    if (type === "down") this.activeNotes.set(pitch, { startBeat: beat, velocity });
  }

  private endNote(pitch: number, endBeat: Beat): void {
    const active = this.activeNotes.get(pitch);
    if (!active) return;
    this.activeNotes.delete(pitch);
    // No time has passed while the beat waits for the count-in to finish.
    if (endBeat === active.startBeat) return;
    this.notes.push({
      id: createNoteId("record"),
      pitch,
      startBeat: active.startBeat,
      durationBeats: Math.max(MIN_NOTE_BEATS, endBeat - active.startBeat),
      velocity: active.velocity,
    });
  }
}
