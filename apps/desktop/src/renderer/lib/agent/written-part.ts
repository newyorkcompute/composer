import type { UIMessage } from "ai";
import type { AudioClip, BarRange, Beat, MidiClip, Project, TrackId } from "@composer/song";
import { barBeats } from "@composer/song/time-signature";

/** What the tools of one reply wrote. Some of it may be gone from the song by now. */
export function writtenClipIds({ parts }: UIMessage): string[] {
  const ids = parts.flatMap((part) => {
    if (!("state" in part) || part.state !== "output-available" || !("output" in part)) return [];
    const { writtenClipIds: written } = (part.output ?? {}) as Record<string, unknown>;
    return Array.isArray(written) ? written.filter((id) => typeof id === "string") : [];
  });
  return [...new Set(ids)];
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
