import {
  barsToBeats,
  expandedAudioClipIterations,
  expandedMidiClipNotes,
  sidechainTracks,
  type MidiClip,
  type Project,
  type Track,
  type TrackGroup,
  type Sends,
  type SharedEffect,
} from "@composer/song";
import type { TrackInserts } from "@composer/song/track-inserts";
import { cloneTrackInserts } from "@composer/song/track-inserts";
import {
  cloneTrackAutomation,
  type TrackAutomation,
} from "@composer/song/track-automation";
import {
  computeAudioClipPlaybackTiming,
  type AudioClipPlaybackTiming,
} from "@composer/desktop/shared/audio-clip-playback-timing";
import {
  buildClipEnvelopeAutomation,
  type EnvelopeAutomationPoint,
} from "@composer/song/clip-envelope";
import { withCrossfades, type CrossfadedAudioClip } from "@composer/song/clip-crossfades";
import { resolveClipAudioRender, type ClipAudioRender } from "./clip-audio-render";
import { MASTER_CHANNEL_ID } from "@composer/song/mix-channels";
import { trackSampleAssetPaths } from "@composer/song/track-samples";
import { isTrackAudible } from "./track-audible";
import { insertsAtTheirPeak } from "./insert-automation";
import { plugins } from "./plugins";
import { insertTailSeconds } from "./track-insert-chain";
import { trackInstrument, type TrackInstrument } from "./track-instrument";

export type BounceMidiEvent = TrackInstrument & {
  trackId: string;
  pitch: number;
  velocity: number;
  startSeconds: number;
  durationSeconds: number;
};

export type BounceAudioEvent = AudioClipPlaybackTiming & {
  clipId: string;
  assetPath: string;
  trackId: string;
  startSeconds: number;
  /** Timeline output duration in seconds. */
  durationSeconds: number;
  render: ClipAudioRender;
  initialGain: number;
  points: readonly EnvelopeAutomationPoint[];
};

export type BounceTrackChannel = {
  trackId: string;
  volume: number;
  pan: number;
  inserts: TrackInserts;
  automation: TrackAutomation;
  groupId?: string;
  sends?: Sends;
};

export type BounceSchedule = {
  durationSeconds: number;
  /** Beat index of project end used for automation and clip scheduling. */
  projectEndBeat: number;
  /** Seconds rendered after project end for effects that ring on. */
  effectTailSeconds: number;
  secondsPerBeat: number;
  masterVolume: number;
  masterInserts: TrackInserts;
  masterAutomation: TrackAutomation;
  channels: readonly BounceTrackChannel[];
  /** The groups that the channels play through. */
  groups: readonly TrackGroup[];
  /** The shared effects that can be heard. */
  sharedEffects: readonly SharedEffect[];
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

  const instrument = trackInstrument(track);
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
      ...instrument,
      pitch: note.pitch,
      velocity: note.velocity / 127,
      startSeconds,
      durationSeconds: clippedDuration,
    });
  }
}

function scheduleAudioClip(
  track: Track,
  clip: CrossfadedAudioClip,
  secondsPerBeat: number,
  endBeat: number,
  events: BounceAudioEvent[],
): void {
  if (track.kind !== "audio") return;
  if (!clipOverlapsProject(clip, endBeat)) return;

  const render = resolveClipAudioRender(clip, 60 / secondsPerBeat);
  for (const iteration of expandedAudioClipIterations(clip)) {
    const playStartBeat = Math.max(0, iteration.startBeat);
    const playEndBeat = Math.min(endBeat, iteration.startBeat + iteration.durationBeats);
    const playDurationBeats = playEndBeat - playStartBeat;
    if (playDurationBeats <= 0) continue;

    const iterationOffsetBeats = playStartBeat - iteration.startBeat;
    const timing = computeAudioClipPlaybackTiming({
      sourceOffsetBeats: clip.sourceOffsetBeats,
      timelineOffsetBeats: iterationOffsetBeats,
      playDurationBeats,
      projectTempoBpm: 60 / secondsPerBeat,
      alignment: clip.alignment,
      reversedFromBeats: clip.reversedFromBeats,
    });
    const envelope = buildClipEnvelopeAutomation(
      clip,
      iteration.clipOffsetBeats + iterationOffsetBeats,
      playDurationBeats,
      secondsPerBeat,
    );

    events.push({
      clipId: clip.id,
      assetPath: clip.assetPath,
      trackId: track.id,
      startSeconds: playStartBeat * secondsPerBeat,
      ...timing,
      durationSeconds: timing.outputDurationSeconds,
      render,
      initialGain: envelope.initialGain,
      points: envelope.points,
    });
  }
}

export type BounceScheduleOptions = {
  /** When true, mute/solo are ignored and all tracks are scheduled. */
  ignoreMixAudibility?: boolean;
};

/**
 * The tracks to play for what is heard: the audible ones, and those that a plugin listens to. Only
 * the native engine has plugins, so for the other one these are just the audible ones.
 */
export function neededTracks(project: Project): readonly Track[] {
  const { tracks, groups, sharedEffects, masterInserts } = project;
  const heard = new Set(tracks.filter((track) => isTrackAudible(track, project)));
  const channels = [...heard, ...groups, ...sharedEffects, { inserts: masterInserts }].map(({ inserts }) => ({
    inserts: inserts.filter((insert) => insert.type === "plugin" && plugins.find(insert.name, "effect")),
  }));
  const sources = new Set(sidechainTracks(tracks, channels));
  return tracks.filter((track) => heard.has(track) || sources.has(track));
}

/**
 * A stem leaves out the group, the shared effects and the whole mix, so stems can be balanced later.
 * The tracks that its plugins listen to are still there, muted.
 */
export function withOnlyTrack(project: Project, track: Track): Project {
  const alone = { ...track, mute: false, solo: false, groupId: undefined, sends: undefined };
  const others = sidechainTracks(project.tracks, [track]).filter(({ id }) => id !== track.id);
  return {
    ...project,
    tracks: [
      alone,
      ...others.map((other) => ({ ...other, mute: true, solo: false, groupId: undefined, sends: undefined })),
    ],
    groups: [],
    sharedEffects: [],
    masterInserts: [],
    masterAutomation: [],
    masterVolume: 1,
  };
}

/** Build a linear schedule of the audible mix, and of what its plugins listen to, from beat 0 through project end. */
export function buildBounceSchedule(
  project: Project,
  options: BounceScheduleOptions = {},
): BounceSchedule {
  const endBeat = barsToBeats(project.lengthBars, project.timeSignature);
  const secondsPerBeat = 60 / project.tempo;
  const projectDurationSeconds = Math.max(0, endBeat * secondsPerBeat);

  const channels: BounceTrackChannel[] = [];
  const midiEvents: BounceMidiEvent[] = [];
  const audioEvents: BounceAudioEvent[] = [];
  const assetPaths = new Set<string>();

  const ignoreMixAudibility = options.ignoreMixAudibility === true;

  for (const track of ignoreMixAudibility ? project.tracks : neededTracks(project)) {
    // One that is only listened to makes no sound of its own.
    if (ignoreMixAudibility || isTrackAudible(track, project)) {
      channels.push({
        trackId: track.id,
        volume: track.volume,
        pan: track.pan,
        inserts: cloneTrackInserts(track.inserts),
        automation: cloneTrackAutomation(track.automation),
        groupId: track.groupId,
        sends: track.sends,
      });
    }

    if (track.kind === "midi") {
      for (const clip of track.clips) {
        scheduleMidiClip(track, clip, secondsPerBeat, endBeat, midiEvents);
      }
      if (track.clips.length > 0) {
        for (const assetPath of trackSampleAssetPaths(track)) assetPaths.add(assetPath);
      }
    } else {
      for (const clip of withCrossfades(track.clips)) {
        scheduleAudioClip(track, clip, secondsPerBeat, endBeat, audioEvents);
        if (clip.assetPath.trim().length > 0) assetPaths.add(clip.assetPath);
      }
    }
  }

  midiEvents.sort((a, b) => a.startSeconds - b.startSeconds);
  audioEvents.sort((a, b) => a.startSeconds - b.startSeconds);

  const masterInserts = cloneTrackInserts(project.masterInserts);
  const groups = project.groups.filter(({ id }) => channels.some(({ groupId }) => groupId === id));
  const groupTails = new Map(
    groups.map(({ id, inserts, automation }) => [
      id,
      insertTailSeconds(id, insertsAtTheirPeak(inserts, automation), secondsPerBeat),
    ]),
  );
  const trackTailSeconds = Math.max(
    0,
    ...channels.map(
      ({ trackId, inserts, automation, groupId = "" }) =>
        insertTailSeconds(trackId, insertsAtTheirPeak(inserts, automation), secondsPerBeat) +
        (groupTails.get(groupId) ?? 0),
    ),
  );
  const sharedEffects = project.sharedEffects.filter(
    ({ id, mute }) => !mute && [...channels, ...groups].some(({ sends }) => sends?.[id]),
  );
  const sharedTailSeconds = Math.max(
    0,
    ...sharedEffects.map(({ id, inserts }) => insertTailSeconds(id, inserts, secondsPerBeat)),
  );
  const effectTailSeconds =
    trackTailSeconds +
    sharedTailSeconds +
    insertTailSeconds(
      MASTER_CHANNEL_ID,
      insertsAtTheirPeak(masterInserts, project.masterAutomation),
      secondsPerBeat,
    );

  return {
    durationSeconds: projectDurationSeconds + effectTailSeconds,
    projectEndBeat: endBeat,
    effectTailSeconds,
    secondsPerBeat,
    masterVolume: project.masterVolume,
    masterInserts,
    masterAutomation: cloneTrackAutomation(project.masterAutomation),
    channels,
    groups,
    sharedEffects,
    midiEvents,
    audioEvents,
    requiredAssetPaths: [...assetPaths],
  };
}
