import {
  expandedAudioClipIterations,
  expandedMidiClipNotes,
  expandedMidiClipNotesInRange,
  type AudioClip,
  type MidiClip,
  type Track,
} from "@/lib/project";
import {
  clipScheduleWindowsForPlayback,
  resolvePlaybackStartBeat,
  type CycleBeatRange,
} from "./playback-cycle";
import { isTrackAudible } from "./track-audible";
import {
  audiblePlaybackWindowsForSpan,
  intersectBeatWindows,
} from "./take-folder-playback";
import { isClipAudibleInTakeFolders } from "@composer/desktop/shared/take-folders";

export interface NormalizedCycleConfig {
  cycleEnabled: boolean;
  cycleRange: CycleBeatRange | null;
}

export function normalizeActiveCycleRange(
  cycleEnabled: boolean,
  cycleRange: CycleBeatRange | null,
  projectEndBeat: number,
): NormalizedCycleConfig {
  if (!cycleEnabled || !cycleRange) {
    return { cycleEnabled: false, cycleRange: null };
  }

  const projectEnd = Math.max(0, projectEndBeat);
  const startBeat = Math.max(0, Math.min(cycleRange.startBeat, projectEnd));
  const endBeat = Math.max(0, Math.min(cycleRange.endBeat, projectEnd));

  if (endBeat <= startBeat) {
    return { cycleEnabled: false, cycleRange: null };
  }

  return {
    cycleEnabled: true,
    cycleRange: { startBeat, endBeat },
  };
}

export function resolveActivePlaybackStartBeat(
  requestedBeat: number,
  cycleEnabled: boolean,
  cycleRange: CycleBeatRange | null,
  projectEndBeat: number,
): number {
  const normalized = normalizeActiveCycleRange(cycleEnabled, cycleRange, projectEndBeat);
  return resolvePlaybackStartBeat(
    requestedBeat,
    normalized.cycleEnabled,
    normalized.cycleRange,
  );
}

export function midiNotesForPlayback(
  clip: MidiClip,
  scheduleFromBeat?: number,
  scheduleUntilBeat?: number,
) {
  if (
    scheduleFromBeat !== undefined &&
    scheduleUntilBeat !== undefined
  ) {
    return expandedMidiClipNotesInRange(clip, scheduleFromBeat, scheduleUntilBeat);
  }
  return expandedMidiClipNotes(clip);
}

export interface PlaybackScheduleEvent {
  transportDelayBeats: number;
  playDurationBeats: number;
  timelineOffsetBeats: number;
}

export function audioSourceOffsetBeats(
  clipSourceOffset: number,
  timelineOffsetBeats: number,
): number {
  return clipSourceOffset + timelineOffsetBeats;
}

const SCHEDULE_BOUNDARY_EPSILON = 1e-9;

export { SCHEDULE_BOUNDARY_EPSILON };

export function playbackScheduleEvent(
  eventStartBeat: number,
  eventDurationBeats: number,
  playbackStartBeat: number,
  scheduleHorizonBeat: number,
  cycleEnabled: boolean,
  cycleRange: CycleBeatRange | null,
): PlaybackScheduleEvent | null {
  const windows = clipScheduleWindowsForPlayback(
    eventStartBeat,
    eventDurationBeats,
    playbackStartBeat,
    scheduleHorizonBeat,
    cycleEnabled,
    cycleRange,
  );
  if (windows.length === 0) return null;

  const window = windows[0]!;
  return {
    transportDelayBeats: Math.max(0, window.timelineStartBeat - playbackStartBeat),
    playDurationBeats: window.durationBeats,
    timelineOffsetBeats: window.clipOffsetBeats,
  };
}

/**
 * Schedule an audio clip once when its play onset falls in the lookahead window.
 * Duration runs to the content horizon (not the lookahead end) so a single
 * Tone.Player.start covers the remaining clip — refill must not re-trigger it.
 */
export function audioLookaheadScheduleEvent(
  clipStartBeat: number,
  clipDurationBeats: number,
  transportOriginBeat: number,
  scheduleFromBeat: number,
  scheduleUntilBeat: number,
  contentHorizonBeat: number,
  cycleEnabled: boolean,
  cycleRange: CycleBeatRange | null,
): PlaybackScheduleEvent | null {
  const windows = clipScheduleWindowsForPlayback(
    clipStartBeat,
    clipDurationBeats,
    transportOriginBeat,
    contentHorizonBeat,
    cycleEnabled,
    cycleRange,
  );
  if (windows.length === 0) return null;

  const window = windows[0]!;
  if (
    window.timelineStartBeat < scheduleFromBeat - SCHEDULE_BOUNDARY_EPSILON ||
    window.timelineStartBeat >= scheduleUntilBeat - SCHEDULE_BOUNDARY_EPSILON
  ) {
    return null;
  }

  return {
    transportDelayBeats: Math.max(0, window.timelineStartBeat - transportOriginBeat),
    playDurationBeats: window.durationBeats,
    timelineOffsetBeats: window.clipOffsetBeats,
  };
}

export function midiLookaheadScheduleEvent(
  noteOnsetBeat: number,
  noteDurationBeats: number,
  transportOriginBeat: number,
  scheduleFromBeat: number,
  scheduleUntilBeat: number,
  contentHorizonBeat: number,
  cycleEnabled: boolean,
  cycleRange: CycleBeatRange | null,
): PlaybackScheduleEvent | null {
  if (
    noteOnsetBeat < scheduleFromBeat - SCHEDULE_BOUNDARY_EPSILON ||
    noteOnsetBeat >= scheduleUntilBeat - SCHEDULE_BOUNDARY_EPSILON
  ) {
    return null;
  }

  const windows = clipScheduleWindowsForPlayback(
    noteOnsetBeat,
    noteDurationBeats,
    noteOnsetBeat,
    contentHorizonBeat,
    cycleEnabled,
    cycleRange,
  );
  if (windows.length === 0) return null;

  const window = windows[0]!;
  return {
    transportDelayBeats: Math.max(0, noteOnsetBeat - transportOriginBeat),
    playDurationBeats: window.durationBeats,
    timelineOffsetBeats: 0,
  };
}

export function midiPlaybackDurationSeconds(
  playDurationBeats: number,
  secondsPerBeat: number,
): number {
  return Math.max(0, playDurationBeats * secondsPerBeat);
}

export function audioClipsForPlaybackSegment(
  tracks: readonly Track[],
  transportOriginBeat: number,
  scheduleFromBeat: number,
  scheduleUntilBeat: number,
  contentHorizonBeat: number,
  cycleEnabled: boolean,
  cycleRange: CycleBeatRange | null,
): AudioClip[] {
  const clipIds = new Set<string>();
  const clips: AudioClip[] = [];

  for (const track of tracks) {
    if (!isTrackAudible(track, tracks) || track.kind !== "audio") continue;
    for (const clip of track.clips) {
      if (clipIds.has(clip.id)) continue;
      if (!isClipAudibleInTakeFolders(clip.id, track.takeFolders)) {
        continue;
      }
      const matchesWindow = expandedAudioClipIterations(clip).some((iteration) => {
        const audibleWindows = audiblePlaybackWindowsForSpan(
          clip.id,
          iteration.startBeat,
          iteration.durationBeats,
          track.takeFolders,
        );
        if (audibleWindows.length === 0) {
          return false;
        }
        return audibleWindows.some((window) => {
          const scheduleSlice = intersectBeatWindows(window, {
            startBeat: scheduleFromBeat,
            durationBeats: scheduleUntilBeat - scheduleFromBeat,
          });
          if (!scheduleSlice) {
            return false;
          }
          return (
            audioLookaheadScheduleEvent(
              scheduleSlice.startBeat,
              scheduleSlice.durationBeats,
              transportOriginBeat,
              scheduleFromBeat,
              scheduleUntilBeat,
              contentHorizonBeat,
              cycleEnabled,
              cycleRange,
            ) !== null
          );
        });
      });
      if (!matchesWindow) continue;
      clipIds.add(clip.id);
      clips.push(clip);
    }
  }

  return clips;
}
