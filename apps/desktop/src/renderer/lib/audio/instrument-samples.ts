import type { EngineSample } from "@composer/engine";
import { isDrumKitId, type RecordedKitId } from "@composer/song/instruments";
import type { MidiNote, TrackSample } from "@composer/song/types";
import { DRUM_SAMPLE_RATE, renderDrum } from "./drum-sounds";
import {
  PIANO_LEVEL,
  pianoReleaseSeconds,
  SAMPLE_RELEASE_SECONDS,
  samplePlaybackRate,
} from "./note-voices";
import { loadPiano, PIANO_SAMPLE_RATE, pianoLayers, pianoRegion } from "./piano-samples";
import {
  loadRecordedDrums,
  RECORDED_DRUMS_LEVEL,
  RECORDED_DRUMS_SAMPLE_RATE,
  recordedHit,
  recordedKit,
} from "./recorded-drums";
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

/** The engine cuts off a ringing hi-hat when another hit of it comes. */
const HI_HAT = 1;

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
  if (isDrumKitId(instrumentId)) {
    return new Map(
      notes.flatMap((note) => {
        const own = samples.find(({ pitch }) => pitch === note.pitch);
        if (own) return [ownSample(own, note, engineSampleRate)];
        return instrumentId === "drum-kit" ? [drumSample(note)] : recordedDrumSamples(instrumentId, note);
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

/** One for each take of the hit. The engine plays them in turn. */
function recordedDrumSamples(
  kit: RecordedKitId,
  { pitch, velocity }: SampledNote,
): [name: string, sample: InstrumentSample][] {
  const hit = recordedHit(kit, pitch, velocity / 127);
  return hit.takeSeconds.map((startSeconds, take) => {
    const recording = `${hit.kit} ${hit.name}, take ${take}`;
    return [
      `${pitch} ${recording}`,
      {
        recording,
        load: async () => {
          await loadRecordedDrums(kit);
          const file = recordedKit(hit.kit)!;
          const start = Math.round(startSeconds * RECORDED_DRUMS_SAMPLE_RATE);
          const end = start + Math.round(hit.durationSeconds * RECORDED_DRUMS_SAMPLE_RATE);
          return Array.from({ length: file.numberOfChannels }, (_, side) =>
            file.getChannelData(side).subarray(start, end),
          );
        },
        sampleRate: RECORDED_DRUMS_SAMPLE_RATE,
        pitch,
        minVelocity: hit.minVelocity,
        maxVelocity: hit.maxVelocity,
        playbackRate: 1,
        level: RECORDED_DRUMS_LEVEL,
        ...(hit.isHiHat && { chokeGroup: HI_HAT }),
      },
    ];
  });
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
