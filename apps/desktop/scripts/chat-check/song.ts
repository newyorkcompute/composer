import { DEFAULT_AUDIO_CLIP_FIELDS, type AudioTrack, type MidiTrack, type Project } from "@composer/song";
import { EMPTY_PROJECT } from "@composer/song/empty";
import { createEmptyAudioTrack, createEmptyMidiTrack } from "@composer/song/helpers";

const SECTIONS = [
  ["Intro", 0, 8],
  ["Verse 1", 8, 16],
  ["Chorus 1", 16, 24],
  ["Verse 2", 24, 32],
  ["Bridge", 32, 36],
  ["Chorus 2", 36, 44],
  ["Outro", 44, 48],
] as const;

/** One clip for each section. A missing file is fine, because nothing here plays. */
function audioTrack(name: string, silentIn: readonly string[] = []): AudioTrack {
  const id = name.toLowerCase();
  return {
    ...createEmptyAudioTrack(name),
    id: `trk-${id}`,
    clips: SECTIONS.filter(([section]) => !silentIn.includes(section)).map(([section, startBar, endBar]) => ({
      ...DEFAULT_AUDIO_CLIP_FIELDS,
      id: `clip-${id}-${section.toLowerCase().replace(" ", "-")}`,
      trackId: `trk-${id}`,
      name: `${name} ${section}`,
      startBeat: startBar * 4,
      durationBeats: (endBar - startBar) * 4,
      assetPath: `assets/${id}.wav`,
      locked: false,
    })),
  };
}

/** A minor, F, C and G, a bar each. */
const CHORDS = [
  [57, 60, 64],
  [53, 57, 60],
  [55, 60, 64],
  [55, 59, 62],
];

const keys: MidiTrack = {
  ...createEmptyMidiTrack("Keys"),
  id: "trk-keys",
  clips: [
    {
      id: "clip-keys",
      trackId: "trk-keys",
      name: "Keys",
      startBeat: 0,
      durationBeats: 192,
      locked: false,
      notes: Array.from({ length: 48 }, (_, bar) =>
        CHORDS[bar % 4]!.map((pitch, voice) => ({
          id: `note-${bar}-${voice}`,
          pitch,
          startBeat: bar * 4,
          durationBeats: 4,
          velocity: 90,
        })),
      ).flat(),
    },
  ],
};

/** A made-up pop song with everything that the requests talk about. */
export const SONG: Project = {
  ...EMPTY_PROJECT,
  name: "Long Way Home",
  tempo: 92,
  key: "A",
  scale: "naturalMinor",
  lengthBars: 48,
  sections: SECTIONS.map(([name, startBar, endBar], index) => ({ id: `section-${index}`, name, startBar, endBar })),
  tracks: [
    audioTrack("Drums"),
    audioTrack("Bass"),
    audioTrack("Guitar"),
    audioTrack("Vocals", ["Intro", "Outro"]),
    keys,
  ],
};
