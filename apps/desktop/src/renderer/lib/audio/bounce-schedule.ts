import {
  barsToBeats,
  expandedAudioClipIterations,
  expandedMidiClipNotes,
  type AudioClip,
  type MidiClip,
  type Project,
  type Track,
} from "@/lib/project";
import type { InstrumentId } from "@composer/desktop/shared/instruments";
import type { TrackInserts } from "@composer/desktop/shared/track-inserts";
import { cloneTrackInserts } from "@composer/desktop/shared/track-inserts";
import {
  cloneTrackAutomation,
  type TrackAutomation,
} from "@composer/desktop/shared/track-automation";
import {
  computeAudioClipPlaybackTiming,
  type AudioClipPlaybackTiming,
} from "@composer/desktop/shared/audio-clip-playback-timing";
import {
  buildClipEnvelopeAutomation,
  type EnvelopeAutomationPoint,
} from "./clip-envelope";
import { resolveTrackInstrumentId } from "./instruments";
import { isTrackAudible } from "./track-audible";
import { computeMaxReverbTailExtensionSeconds } from "./track-insert-chain";
import {
  audiblePlaybackWindowsForSpan,
  filterClipsForTakeFolders,
} from "./take-folder-playback";
import { isClipAudibleInTakeFolders } from "@composer/desktop/shared/take-folders";

const HAT_PITCHES = new Set([42, 44, 46]);

export function isHatPitch(pitch: number): boolean {
  return HAT_PITCHES.has(pitch);
}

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
  /** Achievable wall-clock output passed to GrainPlayer.start duration. */
  outputDurationSeconds: number;
  playerKind: AudioClipPlaybackTiming["playerKind"];
  playbackRate: number;
  pitchPreserving: boolean;
  playbackRateLimited: boolean;
  initialGain: number;
  points: readonly EnvelopeAutomationPoint[];
};

export type BounceTrackChannel = {
  trackId: string;
  volume: number;
  pan: number;
  inserts: TrackInserts;
  automation: TrackAutomation;
};

export type BounceSchedule = {
  durationSeconds: number;
  /** Beat index of project end used for automation and clip scheduling. */
  projectEndBeat: number;
  /** Seconds rendered after project end for enabled reverb tails. */
  reverbTailSeconds: number;
  secondsPerBeat: number;
  masterVolume: number;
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
  if (!isClipAudibleInTakeFolders(clip.id, track.takeFolders)) return;

  const instrumentId = resolveTrackInstrumentId(track);
  const audibleWindows = audiblePlaybackWindowsForSpan(
    clip.id,
    clip.startBeat,
    clip.durationBeats,
    track.takeFolders,
  );

  for (const note of expandedMidiClipNotes(clip)) {
    const noteEnd = note.startBeat + note.durationBeats;
    const inAudibleWindow = audibleWindows.some((window) => {
      const windowEnd = window.startBeat + window.durationBeats;
      return note.startBeat < windowEnd && noteEnd > window.startBeat;
    });
    if (!inAudibleWindow) continue;

    if (note.startBeat >= endBeat || noteEnd <= 0) continue;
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
  clip: AudioClip,
  secondsPerBeat: number,
  endBeat: number,
  events: BounceAudioEvent[],
): void {
  if (track.kind !== "audio") return;
  if (!clipOverlapsProject(clip, endBeat)) return;
  if (!isClipAudibleInTakeFolders(clip.id, track.takeFolders)) return;

  for (const iteration of expandedAudioClipIterations(clip)) {
    const audibleWindows = audiblePlaybackWindowsForSpan(
      clip.id,
      iteration.startBeat,
      iteration.durationBeats,
      track.takeFolders,
    );

    for (const audibleWindow of audibleWindows) {
      const playStartBeat = Math.max(0, audibleWindow.startBeat);
      const playEndBeat = Math.min(
        endBeat,
        audibleWindow.startBeat + audibleWindow.durationBeats,
      );
      const playDurationBeats = playEndBeat - playStartBeat;
      if (playDurationBeats <= 0) continue;

      const sliceOffsetBeats = playStartBeat - iteration.startBeat;
      const timing = computeAudioClipPlaybackTiming({
        sourceOffsetBeats: clip.sourceOffsetBeats,
        timelineOffsetBeats: sliceOffsetBeats,
        playDurationBeats,
        projectTempoBpm: 60 / secondsPerBeat,
        alignment: clip.alignment,
      });
      const envelope = buildClipEnvelopeAutomation(
        clip,
        iteration.clipOffsetBeats + sliceOffsetBeats,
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
        playerKind: timing.playerKind,
        playbackRate: timing.playbackRate,
        pitchPreserving: timing.pitchPreserving,
        playbackRateLimited: timing.playbackRateLimited,
        initialGain: envelope.initialGain,
        points: envelope.points,
      });
    }
  }
}

export type BounceScheduleOptions = {
  /** When set, only these tracks are included in the schedule. */
  includeTrackIds?: readonly string[];
  /** When true, mute/solo are ignored and included tracks are always scheduled. */
  ignoreMixAudibility?: boolean;
  /** Stem renders stay pre-master so they can be balanced independently later. */
  applyMasterVolume?: boolean;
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
  const ignoreMixAudibility = options.ignoreMixAudibility === true;

  for (const track of project.tracks) {
    if (includeTrackIdSet && !includeTrackIdSet.has(track.id)) continue;
    if (!ignoreMixAudibility && !isTrackAudible(track, project.tracks)) continue;
    channels.push({
      trackId: track.id,
      volume: track.volume,
      pan: track.pan,
      inserts: cloneTrackInserts(track.inserts),
      automation: cloneTrackAutomation(track.automation),
    });

    if (track.kind === "midi") {
      for (const clip of filterClipsForTakeFolders(track, track.clips)) {
        scheduleMidiClip(track, clip, secondsPerBeat, endBeat, midiEvents);
      }
    } else {
      for (const clip of filterClipsForTakeFolders(track, track.clips)) {
        scheduleAudioClip(track, clip, secondsPerBeat, endBeat, audioEvents);
        if (clip.assetPath.trim().length > 0) assetPaths.add(clip.assetPath);
      }
    }
  }

  midiEvents.sort((a, b) => a.startSeconds - b.startSeconds);
  audioEvents.sort((a, b) => a.startSeconds - b.startSeconds);

  const reverbTailSeconds = computeMaxReverbTailExtensionSeconds(
    channels.map((channel) => channel.inserts),
  );

  return {
    durationSeconds: projectDurationSeconds + reverbTailSeconds,
    projectEndBeat: endBeat,
    reverbTailSeconds,
    secondsPerBeat,
    masterVolume: options.applyMasterVolume === false ? 1 : project.masterVolume,
    channels,
    midiEvents,
    audioEvents,
    requiredAssetPaths: [...assetPaths],
  };
}
