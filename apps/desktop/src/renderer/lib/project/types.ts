/** Canonical beat-unit project model for EDM songwriting. */

import type { InstrumentId } from "@composer/desktop/shared/instruments";
import type { AudioClipAlignment } from "@composer/desktop/shared/audio-clip-alignment";
import type { ElevenLabsAudioGenerationMetadata } from "@composer/desktop/shared/music-generation-provenance";

export type { InstrumentId };
export type { ElevenLabsAudioGenerationMetadata };

export type Beat = number;
export type Bar = number;

export type ProjectId = string;
export type TrackId = string;
export type ClipId = string;
export type SectionId = string;
export type NoteId = string;
export type TakeId = string;

export const NOTE_NAMES = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
] as const;

export type NoteName = (typeof NOTE_NAMES)[number];

export const SCALE_NAMES = [
  "major",
  "naturalMinor",
  "dorian",
  "mixolydian",
  "phrygian",
  "lydian",
  "locrian",
  "harmonicMinor",
  "melodicMinor",
] as const;

export type ScaleName = (typeof SCALE_NAMES)[number];

export interface TimeSignature {
  beatsPerBar: number;
  beatUnit: number;
}

export interface MidiNote {
  id: NoteId;
  pitch: number;
  startBeat: Beat;
  durationBeats: Beat;
  velocity: number;
}

export interface MidiClip {
  id: ClipId;
  trackId: TrackId;
  name: string;
  startBeat: Beat;
  durationBeats: Beat;
  loopOffsetBeats?: Beat;
  loopLengthBeats?: Beat;
  notes: readonly MidiNote[];
  locked: boolean;
}

export interface AudioClip {
  id: ClipId;
  trackId: TrackId;
  name: string;
  startBeat: Beat;
  durationBeats: Beat;
  assetPath: string;
  /** Source window offset within the asset, in beats. */
  sourceOffsetBeats: Beat;
  /** Linear gain 0–2 (1 = unity). */
  gain: number;
  /** Fade-in ramp beats remaining from this clip's start. */
  fadeInBeats: Beat;
  /** Fade-out ramp beats remaining from this clip's fade-out anchor. */
  fadeOutBeats: Beat;
  /** Beats already consumed of the fade-in ramp at clip start. */
  fadeInOffsetBeats: Beat;
  /** Beats already consumed of the fade-out ramp at clip start. */
  fadeOutOffsetBeats: Beat;
  /**
   * Beat within the clip where the fade-out ramp is measured from.
   * Zero derives the anchor from duration for ordinary clips; when
   * fadeOutOffsetBeats is positive, zero is the explicit local start anchor.
   */
  fadeOutAnchorBeats: Beat;
  locked: boolean;
  /** Provenance for ElevenLabs-generated audio, when present. */
  generationMetadata?: ElevenLabsAudioGenerationMetadata;
  /** Beat-grid alignment metadata for generated audio, when present. */
  alignment?: AudioClipAlignment;
}

/** Defaults for v4 audio clip envelope fields. */
export const DEFAULT_AUDIO_CLIP_FIELDS = {
  sourceOffsetBeats: 0,
  gain: 1,
  fadeInBeats: 0,
  fadeOutBeats: 0,
  fadeInOffsetBeats: 0,
  fadeOutOffsetBeats: 0,
  fadeOutAnchorBeats: 0,
} as const satisfies Pick<
  AudioClip,
  | "sourceOffsetBeats"
  | "gain"
  | "fadeInBeats"
  | "fadeOutBeats"
  | "fadeInOffsetBeats"
  | "fadeOutOffsetBeats"
  | "fadeOutAnchorBeats"
>;

export interface TrackBase {
  id: TrackId;
  name: string;
  mute: boolean;
  solo: boolean;
  volume: number;
  pan: number;
  locked: boolean;
}

export interface MidiTrack extends TrackBase {
  kind: "midi";
  instrumentId: InstrumentId;
  clips: readonly MidiClip[];
}

export interface AudioTrack extends TrackBase {
  kind: "audio";
  clips: readonly AudioClip[];
}

export type Track = MidiTrack | AudioTrack;

export interface Section {
  id: SectionId;
  name: string;
  startBar: Bar;
  endBar: Bar;
  color?: string;
}

export interface BarRange {
  startBar: Bar;
  endBar: Bar;
}

export interface Selection {
  trackIds: readonly TrackId[];
  clipIds: readonly ClipId[];
  noteIds: readonly NoteId[];
  barRange: BarRange | null;
}

export interface Project {
  id: ProjectId;
  name: string;
  tempo: number;
  key: NoteName;
  scale: ScaleName;
  timeSignature: TimeSignature;
  lengthBars: Bar;
  masterVolume: number;
  tracks: readonly Track[];
  sections: readonly Section[];
  selection: Selection;
}

export type ProjectPatch =
  | { type: "addMidiTrack"; track: MidiTrack }
  | { type: "addAudioTrack"; track: AudioTrack }
  | { type: "addMidiClip"; trackId: TrackId; clip: MidiClip }
  | { type: "addAudioClip"; trackId: TrackId; clip: AudioClip }
  | { type: "replaceMidiClip"; trackId: TrackId; clipId: ClipId; clip: MidiClip }
  | { type: "replaceAudioClip"; trackId: TrackId; clipId: ClipId; clip: AudioClip }
  | { type: "removeMidiClip"; trackId: TrackId; clipId: ClipId }
  | { type: "removeAudioClip"; trackId: TrackId; clipId: ClipId }
  | { type: "setMidiClipNotes"; trackId: TrackId; clipId: ClipId; notes: readonly MidiNote[] }
  | {
      type: "addSection";
      section: Pick<Section, "id" | "name" | "startBar" | "endBar" | "color">;
    }
  | { type: "setTrackMute"; trackId: TrackId; mute: boolean };

export interface PreviewTake {
  id: TakeId;
  name: string;
  description?: string;
  patches: readonly ProjectPatch[];
  /** Applied on preview commit but omitted from {@link resolveProject}. */
  commitOnlyPatches?: readonly ProjectPatch[];
}

export interface PreviewTransaction {
  takes: readonly PreviewTake[];
  activeTakeId: TakeId;
}

export interface HistoryEntry {
  project: Project;
  contentRevision: number;
}

export interface ProjectStore {
  committed: Project;
  /** Monotonic counter bumped only when project content changes (not selection). */
  contentRevision: number;
  past: readonly HistoryEntry[];
  future: readonly HistoryEntry[];
  preview: PreviewTransaction | null;
}

export type StoreAction =
  | { type: "LOAD_PROJECT"; project: Project }
  | { type: "SET_SELECTION"; selection: Selection }
  | { type: "SET_TRACK_MUTE"; trackId: TrackId; mute: boolean }
  | { type: "SET_TRACK_SOLO"; trackId: TrackId; solo: boolean }
  | { type: "SET_TRACK_VOLUME"; trackId: TrackId; volume: number }
  | { type: "SET_TRACK_PAN"; trackId: TrackId; pan: number }
  | { type: "SET_MASTER_VOLUME"; volume: number }
  | { type: "SET_TRACK_INSTRUMENT"; trackId: TrackId; instrumentId: InstrumentId }
  | { type: "START_PREVIEW"; transaction: PreviewTransaction }
  | { type: "MERGE_PREVIEW"; transaction: PreviewTransaction }
  | { type: "SET_ACTIVE_TAKE"; takeId: TakeId }
  | { type: "APPLY_PREVIEW" }
  | { type: "REJECT_PREVIEW" }
  | { type: "UNDO" }
  | { type: "REDO" }
  | { type: "COMMIT_PATCHES"; patches: readonly ProjectPatch[] }
  | { type: "ADD_MIDI_TRACK"; track: MidiTrack }
  | { type: "ADD_AUDIO_TRACK"; track: AudioTrack }
  | { type: "ADD_AUDIO_CLIP"; trackId: TrackId; clip: AudioClip }
  | { type: "RENAME_TRACK"; trackId: TrackId; name: string }
  | { type: "REMOVE_TRACKS"; trackIds: TrackId[] }
  | {
      type: "ADD_SECTION";
      section: Pick<Section, "id" | "name" | "startBar" | "endBar" | "color">;
    }
  | {
      type: "SPLIT_SECTION";
      sectionId: SectionId;
      bar: Bar;
      newSection: Pick<Section, "id" | "name" | "color">;
    }
  | {
      type: "UPDATE_SECTION";
      sectionId: SectionId;
      name?: string;
      color?: string | null;
      startBar?: Bar;
      endBar?: Bar;
    }
  | { type: "REMOVE_SECTION"; sectionId: SectionId }
  | { type: "SET_TEMPO"; tempo: number }
  | { type: "SET_KEY"; key: NoteName }
  | { type: "SET_SCALE"; scale: ScaleName }
  | { type: "SET_LENGTH_BARS"; lengthBars: Bar };
