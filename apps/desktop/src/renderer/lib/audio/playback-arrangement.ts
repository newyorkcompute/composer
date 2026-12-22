import type { AudioClip, MidiClip, Project, Track } from "@/lib/project";
import { resolveAudioClipPlayerKind } from "@composer/desktop/shared/audio-clip-playback-timing";
import { resolveTrackInstrumentId } from "./instruments";
import { isTrackAudible } from "./track-audible";

/** Beats to schedule, and the beat playback joins the timeline from. */
export interface ScheduleWindow {
  originBeat: number;
  fromBeat: number;
  untilBeat: number;
}

/** A clip the transport is playing, with the transport events that play it. */
export type ScheduledClip = {
  trackId: string;
  signature: string;
  eventIds: number[];
} & (
  | { kind: "midi"; track: Track; clip: MidiClip }
  | { kind: "audio"; track: Track; clip: AudioClip }
);

export type PlaybackArrangement = Map<string, ScheduledClip>;

/** Signature of a clip that still needs scheduling, so the next sync retries it. */
export const UNSCHEDULED_SIGNATURE = "";

/** Everything that changes how a clip sounds. Names, colors and locks are left out. */
function clipSignature(clip: MidiClip | AudioClip, endBeat: number, instrumentId?: string): string {
  const sound: Partial<MidiClip & AudioClip> = { ...clip };
  delete sound.name;
  delete sound.color;
  delete sound.locked;
  delete sound.generationMetadata;
  return JSON.stringify({
    sound,
    instrumentId,
    // A clip hanging over the project end is cut there, so moving the end changes it.
    playedUntilBeat: Math.min(clip.startBeat + clip.durationBeats, endBeat),
  });
}

/** Every clip that should be heard, keyed by track and clip. */
export function playbackArrangement(project: Project, endBeat: number): PlaybackArrangement {
  const arrangement: PlaybackArrangement = new Map();
  for (const track of project.tracks) {
    if (!isTrackAudible(track, project.tracks)) continue;
    const base = { track, trackId: track.id };
    if (track.kind === "midi") {
      const instrumentId = resolveTrackInstrumentId(track);
      for (const clip of track.clips) {
        const signature = clipSignature(clip, endBeat, instrumentId);
        arrangement.set(`${track.id}:${clip.id}`, {
          ...base, kind: "midi", clip, signature, eventIds: [],
        });
      }
    } else {
      for (const clip of track.clips) {
        const signature = clipSignature(clip, endBeat);
        arrangement.set(`${track.id}:${clip.id}`, {
          ...base, kind: "audio", clip, signature, eventIds: [],
        });
      }
    }
  }
  return arrangement;
}

/** Entries of `from` that `to` lacks or plays differently. */
export function changedClips(
  from: PlaybackArrangement,
  to: PlaybackArrangement,
): Array<[string, ScheduledClip]> {
  return [...from].filter(([key, entry]) => to.get(key)?.signature !== entry.signature);
}

/** Whether `next` can keep using the audio source or synth that `current` plays through. */
export function sharesPlaybackSource(
  current: ScheduledClip,
  next: ScheduledClip | undefined,
): boolean {
  if (!next) return false;
  if (current.kind !== "audio" || next.kind !== "audio") return true;
  return (
    current.clip.assetPath === next.clip.assetPath &&
    resolveAudioClipPlayerKind(current.clip.alignment) ===
      resolveAudioClipPlayerKind(next.clip.alignment)
  );
}
