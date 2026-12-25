import type { EngineSample } from "@composer/engine";
import type { InstrumentId } from "@composer/song/instruments";
import type { MidiNote } from "@composer/song/types";
import { DRUM_SAMPLE_RATE, renderDrum } from "./drum-sounds";
import { PIANO_LEVEL, pianoReleaseSeconds } from "./note-voices";
import { loadPiano, PIANO_SAMPLE_RATE, pianoLayers, pianoRegion } from "./piano-samples";

/** A recording that plays some of an instrument's notes in the native engine. */
export interface InstrumentSample extends Omit<EngineSample, "audioId" | "playbackRate"> {
  /** The same for all samples that share the recording. */
  recording: string;
  load: () => Promise<Float32Array>;
  sampleRate: number;
  /** For an engine at the same sample rate as the recording. */
  playbackRate: number;
}

export type SampledNote = Pick<MidiNote, "pitch" | "velocity">;

export const isSampled = (id: InstrumentId): id is "drum-kit" | "piano" =>
  id === "drum-kit" || id === "piano";

/** All that an instrument needs to play these notes, once each, by name. */
export function instrumentSamples(
  id: "drum-kit" | "piano",
  notes: readonly SampledNote[],
): Map<string, InstrumentSample> {
  const sampleFor = id === "piano" ? pianoSample : drumSample;
  return new Map(notes.map((note) => sampleFor(note)));
}

function drumSample({ pitch }: SampledNote): [name: string, sample: InstrumentSample] {
  const recording = `drum ${pitch}`;
  return [
    recording,
    {
      recording,
      load: async () => renderDrum(pitch),
      sampleRate: DRUM_SAMPLE_RATE,
      pitch,
      playbackRate: 1,
      level: 1,
    },
  ];
}

function pianoSample({ pitch, velocity }: SampledNote): [name: string, sample: InstrumentSample] {
  const region = pianoRegion(pitch, velocity / 127);
  const { layer, offsetSeconds, durationSeconds, playbackRate } = region;
  return [
    `piano ${pitch}, layer ${layer}`,
    {
      recording: `piano ${offsetSeconds}, layer ${layer}`,
      load: async () => {
        await loadPiano();
        const start = offsetSeconds * PIANO_SAMPLE_RATE;
        const samples = pianoLayers()![layer]!.getChannelData(0);
        return samples.subarray(start, start + durationSeconds * PIANO_SAMPLE_RATE);
      },
      sampleRate: PIANO_SAMPLE_RATE,
      pitch,
      minVelocity: region.minVelocity,
      maxVelocity: region.maxVelocity,
      playbackRate,
      level: PIANO_LEVEL,
      releaseSeconds: pianoReleaseSeconds(pitch),
    },
  ];
}
