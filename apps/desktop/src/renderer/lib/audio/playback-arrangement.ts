import {
  expandedMidiClipNotes,
  type AudioClip,
  type MidiClip,
  type MidiNote,
  type MidiTrack,
  type Project,
  type Track,
} from "@composer/song";
import { clipAudioRenderKey, resolveClipAudioRender } from "./clip-audio-render";
import { rememberByObject } from "@composer/song/remember-by-object";
import { withCrossfades, type CrossfadedAudioClip } from "@composer/song/clip-crossfades";
import { isTrackAudible } from "./track-audible";
import { trackInstrument, trackInstrumentKey, type TrackInstrument } from "./track-instrument";

/** One thing a clip plays, in transport time. A cycle schedules it again for each pass. */
export interface ScheduledEvent {
  eventId: number;
  startSeconds: number;
  endSeconds: number;
  /** The note played, for MIDI clips. */
  note?: MidiNote;
  /** Ends the note, for instruments that sustain. */
  releaseEventId?: number;
}

interface ScheduledClipBase {
  track: Track;
  signature: string;
  /** Events that have not finished, including ones now sounding. */
  events: ScheduledEvent[];
}

export interface ScheduledMidiClip extends ScheduledClipBase, TrackInstrument {
  kind: "midi";
  track: MidiTrack;
  clip: MidiClip;
}

export interface ScheduledAudioClip extends ScheduledClipBase {
  kind: "audio";
  clip: CrossfadedAudioClip;
  /** Part of the clip was due before its audio had loaded, so the next sync retries it. */
  missedSource: boolean;
}

/** A clip the transport is playing, with the transport events that play it. */
export type ScheduledClip = ScheduledMidiClip | ScheduledAudioClip;

export type PlaybackArrangement = Map<string, ScheduledClip>;

/** Everything in a clip that changes how it sounds. Names, colors and locks are left out. */
const clipSound = rememberByObject((clip: MidiClip | AudioClip): string => {
  const sound: Record<string, unknown> = { ...clip };
  delete sound.name;
  delete sound.color;
  delete sound.locked;
  delete sound.generationMetadata;
  delete sound.otherTakes;
  return JSON.stringify(sound);
});

function clipSignature(clip: MidiClip | AudioClip, endBeat: number, instrumentKey = ""): string {
  // A clip hanging over the project end is cut there, so moving the end changes it.
  const playedUntilBeat = Math.min(clip.startBeat + clip.durationBeats, endBeat);
  return `${playedUntilBeat} ${instrumentKey} ${clipSound(clip)}`;
}

/** Every clip that should be heard, keyed by track and clip. */
export function playbackArrangement(project: Project, endBeat: number): PlaybackArrangement {
  const arrangement: PlaybackArrangement = new Map();
  for (const track of project.tracks) {
    if (!isTrackAudible(track, project)) continue;
    if (track.kind === "midi") {
      const instrument = trackInstrument(track);
      const instrumentKey = trackInstrumentKey(instrument);
      for (const clip of track.clips) {
        const signature = clipSignature(clip, endBeat, instrumentKey);
        arrangement.set(`${track.id}:${clip.id}`, {
          kind: "midi",
          track,
          clip,
          signature,
          ...instrument,
          events: [],
        });
      }
    } else {
      for (const clip of withCrossfades(track.clips)) {
        const signature = clipSignature(clip, endBeat);
        arrangement.set(`${track.id}:${clip.id}`, {
          kind: "audio",
          track,
          clip,
          signature,
          events: [],
          missedSource: false,
        });
      }
    }
  }
  return arrangement;
}

/** Keys of clips that differ between what is playing and what should be. */
export function changedClipKeys(
  current: PlaybackArrangement,
  next: PlaybackArrangement,
): string[] {
  return [...new Set([...current.keys(), ...next.keys()])].filter((key) => {
    const entry = current.get(key);
    if (entry?.kind === "audio" && entry.missedSource) return true;
    return entry?.signature !== next.get(key)?.signature;
  });
}

/** Whether `next` can keep using the audio source or synth that `current` plays through. */
export function sharesPlaybackSource(
  current: ScheduledClip,
  next: ScheduledClip | undefined,
  tempoBpm: number,
): boolean {
  if (current.kind === "midi") {
    return next?.kind === "midi" && trackInstrumentKey(next) === trackInstrumentKey(current);
  }
  return (
    next?.kind === "audio" &&
    current.clip.assetPath === next.clip.assetPath &&
    clipAudioRenderKey(resolveClipAudioRender(current.clip, tempoBpm)) ===
      clipAudioRenderKey(resolveClipAudioRender(next.clip, tempoBpm))
  );
}

/** Test for notes an edited clip still plays at the same pitch, onset and length. */
export function unchangedNotes(next: ScheduledClip | undefined): (note: MidiNote) => boolean {
  const key = (note: MidiNote) => `${note.pitch}:${note.startBeat}:${note.durationBeats}`;
  const kept = new Set(next?.kind === "midi" ? expandedMidiClipNotes(next.clip).map(key) : []);
  return (note) => kept.has(key(note));
}
