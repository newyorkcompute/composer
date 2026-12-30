import type { UIMessage } from "ai";
import type { AudioClip, BarRange, Beat, MidiClip, Project, TrackId } from "@composer/song";
import { formatBars } from "@composer/song/format-bars";
import { barBeats } from "@composer/song/time-signature";
import { toolSteps } from "@/lib/agent/tool-parts";

/** What the tools of one reply wrote. Some of it may be gone from the song by now. */
export function writtenClipIds(message: UIMessage): string[] {
  return [...new Set(toolSteps(message).flatMap((step) => step.writtenClipIds))];
}

/**
 * For each reply that wrote just one clip, by message id, that clip. Only the newest such reply
 * about a clip counts, or every earlier one would offer the same versions again.
 */
export function newestReplyClips(messages: readonly UIMessage[]): ReadonlyMap<string, string> {
  const replies = new Map<string, string>();
  for (const message of messages) {
    const [clipId, ...others] = writtenClipIds(message);
    if (clipId && others.length === 0) replies.set(clipId, message.id);
  }
  return new Map([...replies].map(([clipId, messageId]) => [messageId, clipId]));
}

export interface WrittenPart {
  trackIds: TrackId[];
  bars: BarRange;
  startBeat: Beat;
  endBeat: Beat;
}

/** Where the clips are in the song now, or null when none are left. */
export function findWrittenPart(
  { tracks, timeSignature }: Project,
  clipIds: readonly string[],
): WrittenPart | null {
  const written = new Set(clipIds);
  const clips = tracks
    .flatMap((track): readonly (MidiClip | AudioClip)[] => track.clips)
    .filter(({ id }) => written.has(id));
  if (clips.length === 0) return null;
  const beatsPerBar = barBeats(timeSignature);
  const startBeat = Math.min(...clips.map((clip) => clip.startBeat));
  const endBeat = Math.max(...clips.map((clip) => clip.startBeat + clip.durationBeats));
  return {
    trackIds: [...new Set(clips.map(({ trackId }) => trackId))],
    bars: {
      startBar: Math.floor(startBeat / beatsPerBar),
      endBar: Math.ceil(endBeat / beatsPerBar),
    },
    startBeat,
    endBeat,
  };
}

/** The clips' tracks and bars, as in "Bass, bars 5–8", or null when none are left. */
export function describeWrittenPart(project: Project, clipIds: readonly string[]): string | null {
  const part = findWrittenPart(project, clipIds);
  if (!part) return null;
  const trackIds = new Set(part.trackIds);
  const names = project.tracks.filter(({ id }) => trackIds.has(id)).map(({ name }) => name);
  return `${names.length > 2 ? `${names.length} parts` : names.join(" and ")}, ${formatBars(part.bars)}`;
}

/** The first of the clips that is audio and still in the song. */
export function findWrittenAudio({ tracks }: Project, clipIds: readonly string[]) {
  const written = new Set(clipIds);
  for (const track of tracks) {
    if (track.kind !== "audio") continue;
    const clip = track.clips.find(({ id }) => written.has(id));
    if (clip) return { track, clip };
  }
  return null;
}
