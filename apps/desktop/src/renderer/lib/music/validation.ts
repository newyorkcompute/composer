const MIDI_VELOCITY_MIN = 1;
const MIDI_VELOCITY_MAX = 127;

export function clampVelocity(velocity: number): number {
  return Math.round(Math.min(MIDI_VELOCITY_MAX, Math.max(MIDI_VELOCITY_MIN, velocity)));
}
