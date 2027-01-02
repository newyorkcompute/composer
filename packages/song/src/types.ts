/** The project model. Positions and lengths are in beats. */

import type { KeyChange } from "./change-key";
import type { ClipTiming } from "./clip-timing-schema";
import type { SampleProfile } from "./sample-profile";
import type { InstrumentId } from "./instrument-ids";
import type { AudioClipAlignment } from "./audio-clip-alignment";
import type { KnobValue, PluginKnob, PluginSound, TrackInserts } from "./track-inserts";
import type {
  TrackAutomation,
  TrackAutomationTarget,
} from "./track-automation";
import type { TimeSignature } from "./time-signature";
import type { AudioGenerationMetadata } from "./music-generation-provenance";
import {
  NOTE_NAMES,
  SCALE_NAMES,
  type NoteName,
  type ScaleName,
} from "./music-theory";

export type { InstrumentId };
export type { TimeSignature };
export type { AudioGenerationMetadata };
export type { ElevenLabsAudioGenerationMetadata } from "./music-generation-provenance";
export type {
  TrackInserts,
} from "./track-inserts";
export type {
  TrackAutomation,
  TrackAutomationLane,
  TrackAutomationPoint,
  TrackAutomationTarget,
} from "./track-automation";
export { NOTE_NAMES, SCALE_NAMES };
export type { NoteName, ScaleName };

/** A quarter note, in every time signature. */
export type Beat = number;
export type Bar = number;

export type ProjectId = string;
export type TrackId = string;
export type ClipId = string;
export type SectionId = string;
export type NoteId = string;
export type TakeId = string;


export interface MidiNote {
  id: NoteId;
  pitch: number;
  startBeat: Beat;
  durationBeats: Beat;
  velocity: number;
}

/** A version of a clip's notes that is kept but not playing. */
export interface MidiClipTake {
  /** Shown to the user. The first take is 1. */
  number: number;
  /** Tells it from a later take that got its number once it was removed. The first take has none. */
  id?: string;
  /** Where the clip started when these notes were put aside. They move along with it. */
  startBeat: Beat;
  notes: readonly MidiNote[];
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
  /** Optional arrangement color override (hex). */
  color?: string;
  /** The take now playing, when the clip has or had more than one. */
  take?: Pick<MidiClipTake, "number" | "id">;
  otherTakes?: readonly MidiClipTake[];
}

/** How one take of a clip lines up with the others. */
export interface ClipTakeFit {
  /** Shown to the user. The first take is 1. */
  number: number;
  /** Gain that makes this take as loud as the first. Applied on top of the clip's own. */
  gain: number;
  /** Added to the first take's source offset to reach the same point in this take. */
  shiftBeats: Beat;
  /**
   * Start of the clip that is hidden while this take plays, because its file has
   * nothing that early. It comes back with a take that does.
   */
  hiddenStart?: { beats: Beat; loopLengthBeats?: Beat };
}

/** A version of a clip's audio that is kept but not playing. */
export interface ClipTake extends ClipTakeFit {
  assetPath: string;
  generationMetadata?: AudioGenerationMetadata;
  alignment?: AudioClipAlignment;
  timing?: ClipTiming;
}

/** A stretch of a clip that plays another take than the rest of it. */
export interface TakePart {
  /** The take that plays here. */
  number: number;
  /** Beats of the first take's file, so that moving or trimming the clip leaves them alone. */
  startBeat: Beat;
  endBeat: Beat;
}

export interface AudioClip {
  id: ClipId;
  trackId: TrackId;
  name: string;
  startBeat: Beat;
  durationBeats: Beat;
  /** Optional loop cycle length in beats when the clip repeats past one cycle. */
  loopLengthBeats?: Beat;
  assetPath: string;
  /** Source window offset within the asset, in beats. */
  sourceOffsetBeats: Beat;
  /**
   * Set when the clip plays its file backwards. Beats of the file are then
   * counted back from here, so `sourceOffsetBeats` still grows towards the right.
   */
  reversedFromBeats?: Beat;
  /** Pitch change that keeps the length. */
  pitchSemitones?: number;
  /** Hits of the file that play earlier or later than they were recorded. */
  timing?: ClipTiming;
  /** What was heard in the file. Read it with `clipSampleProfile`. */
  sampleProfile?: SampleProfile;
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
  /** Optional arrangement color override (hex). */
  color?: string;
  /** How generated audio was made, when present. */
  generationMetadata?: AudioGenerationMetadata;
  /** Beat-grid alignment metadata for generated audio, when present. */
  alignment?: AudioClipAlignment;
  /** The take now playing, when the clip has or had more than one. */
  take?: ClipTakeFit;
  otherTakes?: readonly ClipTake[];
  /** In order and apart from each other. Change them with `playTakeBetween`. */
  takeParts?: readonly TakePart[];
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

/** How much goes into each shared effect, 0–1, by the effect's id. */
export type Sends = Readonly<Record<string, number>>;

export interface TrackBase {
  id: TrackId;
  name: string;
  mute: boolean;
  solo: boolean;
  volume: number;
  pan: number;
  locked: boolean;
  inserts: TrackInserts;
  automation: TrackAutomation;
  /** Which `--track-N` color it has. The store fills it in when the track arrives. */
  colorSlot?: number;
  /** The group it plays through, if any. The tracks of a group are next to each other. */
  groupId?: string;
  sends?: Sends;
}

/** What can change in the mix of a track. Other channels have only some of it. */
export type ChannelMix = Partial<
  Pick<TrackBase, "volume" | "pan" | "inserts" | "automation" | "sends">
>;

/** An instrument from outside Composer, such as a VST3 plugin. */
export type TrackPlugin = PluginSound;

/** A recording of the user's own that a track plays its notes with. */
export interface TrackSample {
  name: string;
  assetPath: string;
  /** The key that plays it as it was recorded. */
  pitch: number;
  /** The only part of the file to play. */
  part?: {
    startSeconds: number;
    endSeconds: number;
    isReversed?: boolean;
  };
}

export interface MidiTrack extends TrackBase {
  kind: "midi";
  /** Also plays the notes where the plugin can't. */
  instrumentId: InstrumentId;
  plugin?: TrackPlugin;
  /**
   * On a drum kit, each takes the place of the drum on its key. Any other instrument has at most
   * one, which plays every key instead of it.
   */
  samples?: readonly TrackSample[];
  clips: readonly MidiClip[];
}

export interface AudioTrack extends TrackBase {
  kind: "audio";
  clips: readonly AudioClip[];
}

export type Track = MidiTrack | AudioTrack;

/** Tracks that share one fader and one set of devices. */
export interface TrackGroup {
  id: string;
  name: string;
  mute: boolean;
  solo: boolean;
  volume: number;
  inserts: TrackInserts;
  automation: TrackAutomation;
  colorSlot: number;
  /** Shows as one row, without its tracks. */
  collapsed: boolean;
  sends?: Sends;
}

/** An effect that several tracks play into, like one reverb for the whole band. */
export interface SharedEffect {
  id: string;
  name: string;
  mute: boolean;
  volume: number;
  inserts: TrackInserts;
}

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

/** Bars of a song, or new empty ones, listed in the order that they should play. */
export type SongPiece =
  | (BarRange & {
      /** What is in it gets new ids, and the bars it repeats keep theirs. */
      isCopy?: boolean;
    })
  | {
      emptyBars: number;
      /** Cut the section around the new bars in two, to make room for a new one. */
      splitsSection?: boolean;
    };

export interface Selection {
  trackIds: readonly TrackId[];
  clipIds: readonly ClipId[];
  noteIds: readonly NoteId[];
  barRange: BarRange | null;
  /** The whole mix or a group, when its devices are open instead of a track's. */
  channelId?: string;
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
  /** Devices on the whole mix, before the master volume and the limiter. */
  masterInserts: TrackInserts;
  masterAutomation: TrackAutomation;
  tracks: readonly Track[];
  groups: readonly TrackGroup[];
  sharedEffects: readonly SharedEffect[];
  sections: readonly Section[];
  selection: Selection;
  /** Files of takes the user removed, deleted once nothing can bring them back. */
  removedTakeAssets?: readonly string[];
  /**
   * Another one each time that bars move on every track, so that an older version of a track can
   * tell whether its place in the song is still the same.
   */
  barOrderId?: string;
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
  | {
      type: "relocateMidiClip";
      fromTrackId: TrackId;
      toTrackId: TrackId;
      clip: MidiClip;
    }
  | {
      type: "relocateAudioClip";
      fromTrackId: TrackId;
      toTrackId: TrackId;
      clip: AudioClip;
    }
  | { type: "setMidiClipNotes"; trackId: TrackId; clipId: ClipId; notes: readonly MidiNote[] }
  | {
      type: "setClipColor";
      trackId: TrackId;
      clipId: ClipId;
      color: string | null;
    }
  | {
      type: "addSection";
      section: Section;
    }
  /** Replaces every section. Build the list with `planSectionEdits`. */
  | { type: "setSections"; sections: readonly Section[] }
  /** The channel is a track or a group. */
  | { type: "renameChannel"; channelId: string; name: string }
  | { type: "setTrackMute"; trackId: TrackId; mute: boolean }
  | { type: "setTrackSolo"; trackId: TrackId; solo: boolean }
  | { type: "setChannelMix"; channelId: string; mix: ChannelMix }
  | { type: "addSharedEffect"; effect: SharedEffect }
  | { type: "setTempo"; tempo: number }
  | { type: "setKey"; key: NoteName; scale: ScaleName }
  | { type: "setTimeSignature"; timeSignature: TimeSignature }
  /** Never shortens the project. */
  | { type: "extendProject"; lengthBars: Bar }
  /** Rearranges the whole song. Build the pieces with a function in `arrange-bars.ts`. */
  | {
      type: "arrangeBars";
      pieces: readonly SongPiece[];
      /** Starts the ids of the clips, notes and points that a cut or a copy adds. */
      idSeed: string;
    };

export const MIN_TEMPO = 20;
export const MAX_TEMPO = 300;

/** The longest project a project file can hold. */
export const MAX_PROJECT_BARS = 10_000;
/** The most sections a project file can hold. */
export const MAX_PROJECT_SECTIONS = 256;

export interface PreviewTake {
  id: TakeId;
  name: string;
  description?: string;
  patches: readonly ProjectPatch[];
  /** Applied on preview commit but omitted from {@link resolveProject}. */
  commitOnlyPatches?: readonly ProjectPatch[];
}

/** What a chat turn has added so far. It is committed as one undo step when the turn ends. */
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
  | { type: "RENAME_PROJECT"; name: string }
  | { type: "SET_SELECTION"; selection: Selection }
  | { type: "SET_TRACK_MUTE"; trackIds: readonly TrackId[]; mute: boolean }
  /** The channels are tracks or groups. Others that are soloed stay so. */
  | { type: "SET_CHANNEL_SOLO"; channelIds: readonly string[]; solo: boolean }
  /** Creates the group, or renames it and changes which tracks it has. */
  | {
      type: "SAVE_TRACK_GROUP";
      group: Pick<TrackGroup, "id" | "name">;
      trackIds: readonly TrackId[];
    }
  | {
      type: "UPDATE_TRACK_GROUP";
      groupId: string;
      changes: Partial<Pick<TrackGroup, "name" | "volume" | "mute">>;
    }
  | { type: "SET_GROUP_COLLAPSED"; groupId: string; collapsed: boolean }
  | { type: "UNGROUP_TRACKS"; groupId: string }
  | { type: "ADD_SHARED_EFFECT"; effect: SharedEffect }
  | {
      type: "UPDATE_SHARED_EFFECT";
      effectId: string;
      changes: Partial<Pick<SharedEffect, "mute" | "volume">>;
    }
  | { type: "REMOVE_SHARED_EFFECT"; effectId: string }
  | { type: "SET_SEND"; channelId: string; effectId: string; amount: number }
  | { type: "SET_TRACK_VOLUME"; trackId: TrackId; volume: number }
  | { type: "SET_TRACK_PAN"; trackId: TrackId; pan: number }
  | { type: "SET_MASTER_VOLUME"; volume: number }
  /** Takes the place of the track's plugin and samples, if any. */
  | { type: "SET_TRACK_INSTRUMENT"; trackId: TrackId; instrumentId: InstrumentId }
  /** The plugin it has keeps its curves. `values` say where its knobs are now. */
  | { type: "SET_TRACK_PLUGIN"; trackId: TrackId; plugin: TrackPlugin; values?: readonly KnobValue[] }
  /** All the samples of the track. They take the place of its plugin, if any. */
  | {
      type: "SET_TRACK_SAMPLES";
      trackId: TrackId;
      samples: readonly TrackSample[];
      /** Which instrument they go on, if not the one it has. */
      instrumentId?: InstrumentId;
    }
  | { type: "START_PREVIEW"; transaction: PreviewTransaction }
  | { type: "MERGE_PREVIEW"; transaction: PreviewTransaction }
  | { type: "APPLY_PREVIEW" }
  | { type: "REJECT_PREVIEW" }
  | { type: "UNDO" }
  | { type: "REDO" }
  /** Puts back an earlier state of this song, as one edit. */
  | { type: "RESTORE_PROJECT"; project: Project }
  | { type: "SELECT_CLIP_TAKE"; clipId: ClipId; takeNumber: number }
  | { type: "REMOVE_CLIP_TAKES"; clipId: ClipId; takeNumbers: readonly number[] }
  | {
      type: "COMMIT_PATCHES";
      patches: readonly ProjectPatch[];
      /** Undo this together with the edit before it, as while a key is held down. */
      joinsLastEdit?: boolean;
    }
  | { type: "ADD_MIDI_TRACK"; track: MidiTrack; afterTrackId?: TrackId }
  | { type: "ADD_AUDIO_TRACK"; track: AudioTrack; afterTrackId?: TrackId }
  /** Puts a track's sound beside it as audio, and mutes the track itself. */
  | { type: "ADD_BOUNCED_TRACK"; sourceTrackId: TrackId; clip: Omit<AudioClip, "trackId"> }
  | { type: "RENAME_TRACK"; trackId: TrackId; name: string }
  | { type: "REMOVE_TRACKS"; trackIds: TrackId[] }
  /** Without a group, the track leaves the one it is in. */
  | { type: "REORDER_TRACKS"; trackId: TrackId; toIndex: number; groupId?: string }
  | {
      type: "ADD_SECTION";
      section: Section;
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
  | { type: "SET_TIME_SIGNATURE"; timeSignature: TimeSignature }
  /** Moves the music too. The two below only change what the key is called. */
  | ({ type: "MOVE_TO_KEY" } & KeyChange)
  | { type: "SET_KEY"; key: NoteName }
  | { type: "SET_SCALE"; scale: ScaleName }
  | { type: "SET_LENGTH_BARS"; lengthBars: Bar }
  /** The channel is a track, a group, or the whole mix. */
  | { type: "SET_CHANNEL_INSERTS"; channelId: string; inserts: TrackInserts }
  /** Someone has set an effect plugin in its own window. */
  | { type: "SET_INSERT_PLUGIN_STATE"; channelId: string; insertId: string; state: string; values?: readonly KnobValue[] }
  /** Has curves offer a knob of an effect, or of what plays the track's notes if there is no `insertId`. */
  | { type: "ADD_PLUGIN_KNOB"; channelId: string; insertId?: string; knob: PluginKnob }
  /** The other way round. Takes its curve away too. */
  | { type: "REMOVE_PLUGIN_KNOB"; channelId: string; insertId?: string; knobId: number }
  /** From here on, the channel is a track, a group, or the whole mix. */
  | {
      type: "UPSERT_TRACK_AUTOMATION_POINT";
      channelId: string;
      target: TrackAutomationTarget;
      point: { id?: string; beat: Beat; value: number };
    }
  | {
      type: "MOVE_TRACK_AUTOMATION_POINTS";
      channelId: string;
      target: TrackAutomationTarget;
      moves: readonly { pointId: string; beat: Beat; value?: number }[];
    }
  | {
      type: "DELETE_TRACK_AUTOMATION_POINTS";
      channelId: string;
      target: TrackAutomationTarget;
      pointIds: string[];
    }
  | {
      type: "SET_TRACK_AUTOMATION_ENABLED";
      channelId: string;
      target: TrackAutomationTarget;
      enabled: boolean;
    }
  | {
      type: "CLEAR_TRACK_AUTOMATION_LANE";
      channelId: string;
      target: TrackAutomationTarget;
    };
