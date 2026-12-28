import type { EngineSample } from "@composer/engine";
import type { MidiNote, TrackSample } from "@composer/song/types";
import { DRUM_SAMPLE_RATE, renderDrum } from "./drum-sounds";
import {
  PIANO_LEVEL,
  pianoReleaseSeconds,
  SAMPLE_RELEASE_SECONDS,
  samplePlaybackRate,
} from "./note-voices";
import { loadPiano, PIANO_SAMPLE_RATE, pianoLayers, pianoRegion } from "./piano-samples";
import { loadSampleSound, sampleSoundKey } from "./sample-sounds";
import type { TrackInstrument } from "./track-instrument";

/** A recording that plays some of an instrument's notes in the native engine. */
export interface InstrumentSample extends Omit<EngineSample, "audioId" | "playbackRate"> {
  /** The same for all samples that share the recording. */
  recording: string;
  /** One side or two. */
  load: () => Promise<readonly Float32Array[]>;
  sampleRate: number;
  /** For an engine at the same sample rate as the recording. */
  playbackRate: number;
}

export type SampledNote = Pick<MidiNote, "pitch" | "velocity">;

/**
 * All that an instrument needs to play these notes, once each, by name. Null for one that plays
 * without recordings.
 */
export function instrumentSamples(
  { instrumentId, samples = [] }: TrackInstrument,
  notes: readonly SampledNote[],
  engineSampleRate: number,
): Map<string, InstrumentSample> | null {
  if (instrumentId === "drum-kit") {
    return new Map(
      notes.map((note) => {
        const own = samples.find(({ pitch }) => pitch === note.pitch);
        return own ? ownSample(own, note, engineSampleRate) : drumSample(note);
      }),
    );
  }
  const [own] = samples;
  if (own) {
    return new Map(
      notes.map((note) => {
        const [name, sample] = ownSample(own, note, engineSampleRate);
        return [name, { ...sample, releaseSeconds: SAMPLE_RELEASE_SECONDS }];
      }),
    );
  }
  return instrumentId === "piano" ? new Map(notes.map((note) => pianoSample(note))) : null;
}

/** One of the user's own, as the engine plays it for a note. */
function ownSample(
  own: TrackSample,
  { pitch }: SampledNote,
  sampleRate: number,
): [name: string, sample: InstrumentSample] {
  return [
    `own ${pitch}`,
    {
      recording: sampleSoundKey(own, sampleRate),
      load: async () => {
        const sound = await loadSampleSound(own, sampleRate);
        return Array.from({ length: Math.min(2, sound.numberOfChannels) }, (_, side) =>
          sound.getChannelData(side),
        );
      },
      sampleRate,
      pitch,
      playbackRate: samplePlaybackRate(own, pitch),
      level: 1,
    },
  ];
}

function drumSample({ pitch }: SampledNote): [name: string, sample: InstrumentSample] {
  const recording = `drum ${pitch}`;
  return [
    recording,
    {
      recording,
      load: async () => [renderDrum(pitch)],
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
        return [samples.subarray(start, start + durationSeconds * PIANO_SAMPLE_RATE)];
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
