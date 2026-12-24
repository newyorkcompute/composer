import { computeAudioClipPlaybackTiming, type AudioClipPlaybackTiming } from "@composer/desktop/shared/audio-clip-playback-timing";
import {
  buildClipEnvelopeAutomation,
  type EnvelopeAutomationPoint,
} from "@composer/song/clip-envelope";
import type { CrossfadedAudioClip } from "@composer/song/clip-crossfades";
import type { PlaybackScheduleEvent } from "./playback-schedule";

export type LiveAudioClipSchedule = {
  timing: AudioClipPlaybackTiming;
  envelope: { initialGain: number; points: EnvelopeAutomationPoint[] };
  transportDelaySeconds: number;
};

export function buildLiveAudioClipSchedule(
  clip: CrossfadedAudioClip,
  event: Pick<
    PlaybackScheduleEvent,
    "timelineOffsetBeats" | "playDurationBeats" | "transportDelayBeats"
  >,
  secondsPerBeat: number,
  envelopeOffsetBeats = event.timelineOffsetBeats,
): LiveAudioClipSchedule {
  const timing = computeAudioClipPlaybackTiming({
    sourceOffsetBeats: clip.sourceOffsetBeats,
    timelineOffsetBeats: event.timelineOffsetBeats,
    playDurationBeats: event.playDurationBeats,
    projectTempoBpm: 60 / secondsPerBeat,
    alignment: clip.alignment,
    reversedFromBeats: clip.reversedFromBeats,
  });
  const envelope = buildClipEnvelopeAutomation(
    clip,
    envelopeOffsetBeats,
    event.playDurationBeats,
    secondsPerBeat,
  );

  return {
    timing,
    envelope,
    transportDelaySeconds: event.transportDelayBeats * secondsPerBeat,
  };
}
