import {
  barsToBeats,
  expandedAudioClipIterations,
  expandedMidiClipNotes,
  type MidiClip,
  type Project,
  type Track,
  type TrackGroup,
  type Sends,
  type SharedEffect,
} from "@composer/song";
import type { InstrumentId } from "@composer/song/instrument-ids";
import type { TrackInserts } from "@composer/song/track-inserts";
import { cloneTrackInserts } from "@composer/song/track-inserts";
import {
  cloneTrackAutomation,
  type TrackAutomation,
} from "@composer/song/track-automation";
import {
  computeAudioClipPlaybackTiming,
} from "@composer/desktop/shared/audio-clip-playback-timing";
import {
  buildClipEnvelopeAutomation,
  type EnvelopeAutomationPoint,
} from "@composer/song/clip-envelope";
import { withCrossfades, type CrossfadedAudioClip } from "@composer/song/clip-crossfades";
import { resolveClipAudioRender, type ClipAudioRender } from "./clip-audio-render";
import { resolveTrackInstrumentId } from "@composer/song/instruments";
import { isTrackAudible } from "./track-audible";
import { insertsAtTheirPeak } from "./insert-automation";
import { insertTailSeconds } from "./track-insert-chain";

export type BounceMidiEvent = {
  trackId: string;
  instrumentId: InstrumentId;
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
  /** Timeline output duration in seconds. */
  durationSeconds: number;
  sourceDurationSeconds: number;
  /** Timeline-requested output before source/rate caps. */
  requestedOutputDurationSeconds: number;
  /** Achievable wall-clock output passed to Player.start. */
  outputDurationSeconds: number;
  playbackRate: number;
  render: ClipAudioRender;
  playbackRateLimited: boolean;
  isReversed: boolean;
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

  const instrumentId = resolveTrackInstrumentId(track);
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
      instrumentId,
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
      sourceOffsetSeconds: timing.sourceOffsetSeconds,
      durationSeconds: timing.outputDurationSeconds,
      sourceDurationSeconds: timing.sourceDurationSeconds,
      requestedOutputDurationSeconds: timing.requestedOutputDurationSeconds,
      outputDurationSeconds: timing.outputDurationSeconds,
      playbackRate: timing.playbackRate,
      render,
      playbackRateLimited: timing.playbackRateLimited,
      isReversed: timing.isReversed,
      initialGain: envelope.initialGain,
      points: envelope.points,
    });
  }
}

export type BounceScheduleOptions = {
  /** When set, only these tracks are included in the schedule. */
  includeTrackIds?: readonly string[];
  /** When true, mute/solo are ignored and included tracks are always scheduled. */
  ignoreMixAudibility?: boolean;
  /** Stem renders leave out the group, the shared effects and the whole mix, so they can be balanced independently later. */
  applyMaster?: boolean;
};

/** Build a linear schedule of the audible mix from beat 0 through project end. */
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

  const includeTrackIdSet = options.includeTrackIds
    ? new Set(options.includeTrackIds)
    : null;
  const isMastered = options.applyMaster !== false;
  const ignoreMixAudibility = options.ignoreMixAudibility === true;

  for (const track of project.tracks) {
    if (includeTrackIdSet && !includeTrackIdSet.has(track.id)) continue;
    if (!ignoreMixAudibility && !isTrackAudible(track, project)) continue;
    channels.push({
      trackId: track.id,
      volume: track.volume,
      pan: track.pan,
      inserts: cloneTrackInserts(track.inserts),
      automation: cloneTrackAutomation(track.automation),
      groupId: isMastered ? track.groupId : undefined,
      sends: isMastered ? track.sends : undefined,
    });

    if (track.kind === "midi") {
      for (const clip of track.clips) {
        scheduleMidiClip(track, clip, secondsPerBeat, endBeat, midiEvents);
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

  const masterInserts = isMastered ? cloneTrackInserts(project.masterInserts) : [];
  const groups = project.groups.filter(({ id }) => channels.some(({ groupId }) => groupId === id));
  const groupTails = new Map(
    groups.map(({ id, inserts }) => [id, insertTailSeconds(inserts, secondsPerBeat)]),
  );
  const trackTailSeconds = Math.max(
    0,
    ...channels.map(
      ({ inserts, automation, groupId = "" }) =>
        insertTailSeconds(insertsAtTheirPeak(inserts, automation), secondsPerBeat) +
        (groupTails.get(groupId) ?? 0),
    ),
  );
  const sharedEffects = project.sharedEffects.filter(
    ({ id, mute }) => !mute && [...channels, ...groups].some(({ sends }) => sends?.[id]),
  );
  const sharedTailSeconds = Math.max(
    0,
    ...sharedEffects.map(({ inserts }) => insertTailSeconds(inserts, secondsPerBeat)),
  );
  const effectTailSeconds =
    trackTailSeconds + sharedTailSeconds + insertTailSeconds(masterInserts, secondsPerBeat);

  return {
    durationSeconds: projectDurationSeconds + effectTailSeconds,
    projectEndBeat: endBeat,
    effectTailSeconds,
    secondsPerBeat,
    masterVolume: isMastered ? project.masterVolume : 1,
    masterInserts,
    channels,
    groups,
    sharedEffects,
    midiEvents,
    audioEvents,
    requiredAssetPaths: [...assetPaths],
  };
}
