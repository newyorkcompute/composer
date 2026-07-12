import type { MidiNote } from "@/lib/project";

export const MIDI_PITCH_MIN = 0;
export const MIDI_PITCH_MAX = 127;
export const MIDI_VELOCITY_MIN = 1;
export const MIDI_VELOCITY_MAX = 127;

export interface NoteValidationError {
  field: string;
  message: string;
}

export function validateMidiNote(note: MidiNote): NoteValidationError[] {
  const errors: NoteValidationError[] = [];
  if (!Number.isFinite(note.pitch) || note.pitch < MIDI_PITCH_MIN || note.pitch > MIDI_PITCH_MAX) {
    errors.push({ field: "pitch", message: `Pitch must be ${MIDI_PITCH_MIN}-${MIDI_PITCH_MAX}` });
  }
  if (!Number.isFinite(note.startBeat) || note.startBeat < 0) {
    errors.push({ field: "startBeat", message: "startBeat must be >= 0" });
  }
  if (!Number.isFinite(note.durationBeats) || note.durationBeats <= 0) {
    errors.push({ field: "durationBeats", message: "durationBeats must be > 0" });
  }
  if (
    !Number.isFinite(note.velocity) ||
    note.velocity < MIDI_VELOCITY_MIN ||
    note.velocity > MIDI_VELOCITY_MAX
  ) {
    errors.push({
      field: "velocity",
      message: `Velocity must be ${MIDI_VELOCITY_MIN}-${MIDI_VELOCITY_MAX}`,
    });
  }
  return errors;
}

export function isValidMidiNote(note: MidiNote): boolean {
  return validateMidiNote(note).length === 0;
}

export function assertValidNotes(notes: readonly MidiNote[]): void {
  for (const note of notes) {
    const errors = validateMidiNote(note);
    if (errors.length > 0) {
      throw new Error(`Invalid MIDI note ${note.id}: ${errors.map((e) => e.message).join(", ")}`);
    }
  }
}

export function clampVelocity(velocity: number): number {
  return Math.round(Math.min(MIDI_VELOCITY_MAX, Math.max(MIDI_VELOCITY_MIN, velocity)));
}

export function clampPitch(pitch: number): number {
  return Math.round(Math.min(MIDI_PITCH_MAX, Math.max(MIDI_PITCH_MIN, pitch)));
}
