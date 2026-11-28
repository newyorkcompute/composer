import {
  expandedAudioClipIterations,
  expandedMidiClipNotes,
  type AudioClip,
  type MidiClip,
  type Project,
  type Track,
} from "@/lib/project";
import {
  projectLengthBeats,
  secondsBetweenBeats,
  secondsFromOriginToBeat,
  tempoAtBeat,
  type TempoMap,
} from "@composer/desktop/shared/tempo-meter-map";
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
  tempoMap: TempoMap;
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
  tempoMap: TempoMap,
  endBeat: number,
  events: BounceMidiEvent[],
): void {
  if (track.kind !== "midi") return;
  if (!clipOverlapsProject(clip, endBeat)) return;

  const instrumentId = resolveTrackInstrumentId(track);
  for (const note of expandedMidiClipNotes(clip)) {
    if (note.startBeat >= endBeat || note.startBeat + note.durationBeats <= 0) continue;
    const playStartBeat = Math.max(0, note.startBeat);
    const playEndBeat = Math.min(endBeat, note.startBeat + note.durationBeats);
    if (playEndBeat <= playStartBeat) continue;

    const startSeconds = secondsFromOriginToBeat(tempoMap, playStartBeat);
    const clippedDuration = secondsBetweenBeats(tempoMap, playStartBeat, playEndBeat);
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
  tempoMap: TempoMap,
  endBeat: number,
  events: BounceAudioEvent[],
): void {
  if (track.kind !== "audio") return;
  if (!clipOverlapsProject(clip, endBeat)) return;

  for (const iteration of expandedAudioClipIterations(clip)) {
    const playStartBeat = Math.max(0, iteration.startBeat);
    const playEndBeat = Math.min(endBeat, iteration.startBeat + iteration.durationBeats);
    const playDurationBeats = playEndBeat - playStartBeat;
    if (playDurationBeats <= 0) continue;

    const iterationOffsetBeats = playStartBeat - iteration.startBeat;
    const secondsPerBeatAtStart = 60 / tempoAtBeat(tempoMap, playStartBeat);
    const timing = computeAudioClipPlaybackTiming({
      sourceOffsetBeats: clip.sourceOffsetBeats,
      timelineOffsetBeats: iterationOffsetBeats,
      playDurationBeats,
      projectTempoBpm: tempoAtBeat(tempoMap, playStartBeat),
      alignment: clip.alignment,
    });
    const envelope = buildClipEnvelopeAutomation(
      clip,
      iteration.clipOffsetBeats + iterationOffsetBeats,
      playDurationBeats,
      secondsPerBeatAtStart,
    );

    events.push({
      clipId: clip.id,
      assetPath: clip.assetPath,
      trackId: track.id,
      startSeconds: secondsFromOriginToBeat(tempoMap, playStartBeat),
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
  const endBeat = projectLengthBeats(project.lengthBars, project.meterMap);
  const secondsPerBeat = 60 / project.tempo;
  const projectDurationSeconds = secondsFromOriginToBeat(project.tempoMap, endBeat);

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
      for (const clip of track.clips) {
        scheduleMidiClip(track, clip, project.tempoMap, endBeat, midiEvents);
      }
    } else {
      for (const clip of track.clips) {
        scheduleAudioClip(track, clip, project.tempoMap, endBeat, audioEvents);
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
    tempoMap: project.tempoMap,
    masterVolume: options.applyMasterVolume === false ? 1 : project.masterVolume,
    channels,
    midiEvents,
    audioEvents,
    requiredAssetPaths: [...assetPaths],
  };
}
