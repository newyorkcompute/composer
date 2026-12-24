/** The rate the pitch model was trained at. */
export const PITCH_SAMPLE_RATE = 16_000;
export const PITCH_FRAME_SAMPLES = 256;
export const PITCH_FRAME_SECONDS = PITCH_FRAME_SAMPLES / PITCH_SAMPLE_RATE;

/** One value per frame of {@link PITCH_FRAME_SECONDS}. */
export interface PitchTrack {
  /** MIDI pitch, with fractions. */
  pitches: Float32Array;
  /** How likely the frame has a pitch at all, from 0 to 1. */
  confidences: Float32Array;
  loudnessDb: Float32Array;
}
