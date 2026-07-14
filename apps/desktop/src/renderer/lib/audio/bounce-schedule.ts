import {
  barsToBeats,
  expandedMidiClipNotes,
  type AudioClip,
  type MidiClip,
  type Project,
  type Track,
} from "@/lib/project";
import {
  buildClipEnvelopeAutomation,
  type EnvelopeAutomationPoint,
} from "./clip-envelope";
import { isTrackAudible } from "./track-audible";

const HAT_PITCHES = new Set([42, 44, 46]);

export type BounceVoiceKind = "drums" | "bass" | "chords" | "lead" | "default";

export function bounceTrackVoiceKind(track: Track): BounceVoiceKind {
  const name = track.name.toLowerCase();
  if (name.includes("drum")) return "drums";
  if (name.includes("bass")) return "bass";
  if (name.includes("chord") || name.includes("pad")) return "chords";
  if (name.includes("lead") || name.includes("melody") || name.includes("hook")) {
    return "lead";
  }
  return "default";
}

export function isHatPitch(pitch: number): boolean {
  return HAT_PITCHES.has(pitch);
}

export type BounceMidiEvent = {
  trackId: string;
  voice: BounceVoiceKind;
  pitch: number;
  velocity: number;
  startSeconds: number;
  durationSeconds: number;
};

export type BounceAudioEvent = {
  clipId: string;
  assetPath: string;
  trackId: string;
  startSeconds: number;
  sourceOffsetSeconds: number;
  durationSeconds: number;
  initialGain: number;
  points: readonly EnvelopeAutomationPoint[];
};

export type BounceTrackChannel = {
  trackId: string;
  volume: number;
};

export type BounceSchedule = {
  durationSeconds: number;
  secondsPerBeat: number;
  channels: readonly BounceTrackChannel[];
  midiEvents: readonly BounceMidiEvent[];
  audioEvents: readonly BounceAudioEvent[];
  requiredAssetPaths: readonly string[];
};

function clipOverlapsProject(clip: { startBeat: number; durationBeats: number }, endBeat: number): boolean {
  return clip.durationBeats > 0 && clip.startBeat < endBeat && clip.startBeat + clip.durationBeats > 0;
}

function scheduleMidiClip(
  track: Track,
  clip: MidiClip,
  secondsPerBeat: number,
  endBeat: number,
  events: BounceMidiEvent[],
): void {
  if (track.kind !== "midi") return;
  if (!clipOverlapsProject(clip, endBeat)) return;

  const voice = bounceTrackVoiceKind(track);
  for (const note of expandedMidiClipNotes(clip)) {
    if (note.startBeat >= endBeat || note.startBeat + note.durationBeats <= 0) continue;
    const startSeconds = Math.max(0, note.startBeat) * secondsPerBeat;
    const rawDuration = note.durationBeats * secondsPerBeat;
    const clippedDuration =
      note.startBeat < 0
        ? Math.max(0, (note.startBeat + note.durationBeats) * secondsPerBeat)
        : Math.min(rawDuration, (endBeat - note.startBeat) * secondsPerBeat);
    if (clippedDuration <= 0) continue;

    events.push({
      trackId: track.id,
      voice,
      pitch: note.pitch,
      velocity: note.velocity / 127,
      startSeconds,
      durationSeconds: clippedDuration,
    });
  }
}

function scheduleAudioClip(
  track: Track,
  clip: AudioClip,
  secondsPerBeat: number,
  endBeat: number,
  events: BounceAudioEvent[],
): void {
  if (track.kind !== "audio") return;
  if (!clipOverlapsProject(clip, endBeat)) return;

  const playStartBeat = Math.max(0, clip.startBeat);
  const playEndBeat = Math.min(endBeat, clip.startBeat + clip.durationBeats);
  const playDurationBeats = playEndBeat - playStartBeat;
  if (playDurationBeats <= 0) return;

  const timelineOffsetBeats = playStartBeat - clip.startBeat;
  const sourceOffsetSeconds =
    (clip.sourceOffsetBeats + timelineOffsetBeats) * secondsPerBeat;
  const envelope = buildClipEnvelopeAutomation(
    clip,
    timelineOffsetBeats,
    playDurationBeats,
    secondsPerBeat,
  );

  events.push({
    clipId: clip.id,
    assetPath: clip.assetPath,
    trackId: track.id,
    startSeconds: playStartBeat * secondsPerBeat,
    sourceOffsetSeconds,
    durationSeconds: playDurationBeats * secondsPerBeat,
    initialGain: envelope.initialGain,
    points: envelope.points,
  });
}

export type BounceScheduleOptions = {
  /** When set, only these tracks are included in the schedule. */
  includeTrackIds?: readonly string[];
  /** When true, mute/solo are ignored and included tracks are always scheduled. */
  ignoreMixAudibility?: boolean;
};

/** Build a linear schedule of the audible mix from beat 0 through project end. */
export function buildBounceSchedule(
  project: Project,
  options: BounceScheduleOptions = {},
): BounceSchedule {
  const endBeat = barsToBeats(project.lengthBars, project.timeSignature);
  const secondsPerBeat = 60 / project.tempo;
  const durationSeconds = Math.max(0, endBeat * secondsPerBeat);

  const channels: BounceTrackChannel[] = [];
  const midiEvents: BounceMidiEvent[] = [];
  const audioEvents: BounceAudioEvent[] = [];
  const assetPaths = new Set<string>();

  const includeTrackIds = options.includeTrackIds;
  const ignoreMixAudibility = options.ignoreMixAudibility === true;

  for (const track of project.tracks) {
    if (includeTrackIds && !includeTrackIds.includes(track.id)) continue;
    if (!ignoreMixAudibility && !isTrackAudible(track, project.tracks)) continue;
    channels.push({ trackId: track.id, volume: track.volume });

    if (track.kind === "midi") {
      for (const clip of track.clips) {
        scheduleMidiClip(track, clip, secondsPerBeat, endBeat, midiEvents);
      }
    } else {
      for (const clip of track.clips) {
        scheduleAudioClip(track, clip, secondsPerBeat, endBeat, audioEvents);
        if (clip.assetPath.trim().length > 0) assetPaths.add(clip.assetPath);
      }
    }
  }

  midiEvents.sort((a, b) => a.startSeconds - b.startSeconds);
  audioEvents.sort((a, b) => a.startSeconds - b.startSeconds);

  return {
    durationSeconds,
    secondsPerBeat,
    channels,
    midiEvents,
    audioEvents,
    requiredAssetPaths: [...assetPaths],
  };
}
