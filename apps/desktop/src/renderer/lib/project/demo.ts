import { createDefaultTrackAutomation } from "@composer/desktop/shared/track-automation";
import {
  createDefaultMeterMap,
  createDefaultTempoMap,
} from "@composer/desktop/shared/tempo-meter-map";
import { createDefaultTrackInserts } from "@composer/desktop/shared/track-inserts";
import { PALETTE } from "@/lib/ui/palette";
import type { Project } from "./types";

/** Realistic EDM demo project: 128 BPM A minor, 48 bars, four sections. */
const DEMO_TRACKS = [
    {
      id: "trk-drums",
      name: "Drums",
      kind: "midi",
      instrumentId: "drum-kit",
      mute: false,
      solo: false,
      volume: 0.9,
      pan: 0,
      locked: false,
      clips: [
        {
          id: "clip-drums-drop1",
          trackId: "trk-drums",
          name: "Drop Drums",
          startBeat: 32,
          durationBeats: 64,
          locked: false,
          notes: [
            { id: "n-k1", pitch: 36, startBeat: 32, durationBeats: 0.25, velocity: 110 },
            { id: "n-k2", pitch: 36, startBeat: 34, durationBeats: 0.25, velocity: 105 },
            { id: "n-s1", pitch: 38, startBeat: 36, durationBeats: 0.25, velocity: 100 },
            { id: "n-h1", pitch: 42, startBeat: 32.5, durationBeats: 0.125, velocity: 70 },
            { id: "n-h2", pitch: 42, startBeat: 33, durationBeats: 0.125, velocity: 65 },
          ],
        },
      ],
    },
    {
      id: "trk-chords",
      name: "Chords",
      kind: "midi",
      instrumentId: "warm-pad",
      mute: false,
      solo: false,
      volume: 0.7,
      pan: 0,
      locked: false,
      clips: [
        {
          id: "clip-chords-break",
          trackId: "trk-chords",
          name: "Pad Stabs",
          startBeat: 96,
          durationBeats: 32,
          locked: false,
          notes: [
            { id: "n-c1", pitch: 57, startBeat: 96, durationBeats: 4, velocity: 75 },
            { id: "n-c2", pitch: 60, startBeat: 96, durationBeats: 4, velocity: 72 },
            { id: "n-c3", pitch: 64, startBeat: 96, durationBeats: 4, velocity: 70 },
            { id: "n-c4", pitch: 60, startBeat: 100, durationBeats: 4, velocity: 74 },
            { id: "n-c5", pitch: 63, startBeat: 100, durationBeats: 4, velocity: 71 },
            { id: "n-c6", pitch: 67, startBeat: 100, durationBeats: 4, velocity: 69 },
          ],
        },
      ],
    },
    {
      id: "trk-lead",
      name: "Lead",
      kind: "midi",
      instrumentId: "square-lead",
      mute: false,
      solo: false,
      volume: 0.8,
      pan: 0,
      locked: false,
      clips: [
        {
          id: "clip-lead-hook",
          trackId: "trk-lead",
          name: "Hook",
          startBeat: 128,
          durationBeats: 16,
          locked: false,
          notes: [
            { id: "n-l1", pitch: 69, startBeat: 128, durationBeats: 0.5, velocity: 100 },
            { id: "n-l2", pitch: 72, startBeat: 128.5, durationBeats: 0.5, velocity: 98 },
            { id: "n-l3", pitch: 76, startBeat: 129, durationBeats: 1, velocity: 102 },
            { id: "n-l4", pitch: 74, startBeat: 130.5, durationBeats: 0.5, velocity: 96 },
            { id: "n-l5", pitch: 72, startBeat: 131, durationBeats: 1, velocity: 94 },
          ],
        },
      ],
    },
    {
      id: "trk-bass",
      name: "Bass",
      kind: "midi",
      instrumentId: "sub-bass",
      mute: false,
      solo: false,
      volume: 0.85,
      pan: 0,
      locked: false,
      clips: [
        {
          id: "clip-bass-drop1",
          trackId: "trk-bass",
          name: "Bass Groove",
          startBeat: 32,
          durationBeats: 32,
          locked: false,
          notes: [
            { id: "n-b1", pitch: 33, startBeat: 32, durationBeats: 1, velocity: 95 },
            { id: "n-b2", pitch: 33, startBeat: 34, durationBeats: 1, velocity: 90 },
            { id: "n-b3", pitch: 36, startBeat: 36, durationBeats: 1, velocity: 92 },
            { id: "n-b4", pitch: 38, startBeat: 38, durationBeats: 1, velocity: 88 },
          ],
        },
      ],
    },
    {
      id: "trk-arp",
      name: "Arp",
      kind: "midi",
      instrumentId: "arp-pluck",
      mute: false,
      solo: false,
      volume: 0.75,
      pan: 0,
      locked: false,
      clips: [],
    },
];

const DEMO_TEMPO = 128;
const DEMO_TIME_SIGNATURE = { beatsPerBar: 4, beatUnit: 4 } as const;

export const DEMO_PROJECT: Project = {
  id: "proj-edm-demo",
  name: "Neon Pulse",
  tempo: DEMO_TEMPO,
  key: "A",
  scale: "naturalMinor",
  timeSignature: DEMO_TIME_SIGNATURE,
  tempoMap: createDefaultTempoMap(DEMO_TEMPO, () => "demo-tempo-origin"),
  meterMap: createDefaultMeterMap(DEMO_TIME_SIGNATURE, () => "demo-meter-origin"),
  lengthBars: 48,
  masterVolume: 1,
  sections: [
    { id: "sec-intro", name: "Intro", startBar: 0, endBar: 8, color: PALETTE.neutral600 },
    { id: "sec-drop1", name: "Drop", startBar: 8, endBar: 24, color: PALETTE.blue500 },
    { id: "sec-break", name: "Breakdown", startBar: 24, endBar: 32, color: PALETTE.blue400 },
    { id: "sec-drop2", name: "Drop 2", startBar: 32, endBar: 48, color: PALETTE.red500 },
  ],
  selection: {
    trackIds: [],
    clipIds: [],
    noteIds: [],
    barRange: { startBar: 8, endBar: 16 },
  },
  tracks: DEMO_TRACKS.map((track) => ({
    ...track,
    inserts: createDefaultTrackInserts(),
    automation: createDefaultTrackAutomation(),
  })) as Project["tracks"],
};
