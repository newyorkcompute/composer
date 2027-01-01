import type { AgentToolInput } from "@composer/assistant/agent-tools";
import type { ProjectPatch } from "@composer/song";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { resolveAudioClipId } from "@/lib/agent/resolve-audio-clip";
import { turnClipIntoNotes } from "@/lib/editor/clip-to-notes";
import { notesStillFit } from "@/lib/editor/notes-still-fit";
import { hasRoomForTrack, TRACK_LIMIT_MESSAGE } from "@/lib/editor/track-limit";
import { findAudioClipById } from "@/lib/music/find-audio-clip";
import {
  isMusicRequestTracked,
  trackMusicRequest,
  untrackMusicRequest,
} from "@/lib/music/music-request-tracker";
import { shortName } from "@/lib/music/short-name";

const ACCURACY_NOTE =
  "Most notes of a clear hum are right, but some can be wrong, so ask the user to listen. Fix what they point out with editNotes.";

/** Writes the melody of an audio clip as notes on a new track, and mutes the clip's own track. */
export async function runTurnIntoNotes(
  { clipId: explicitClipId, name, instrument, keepOriginal = false }: AgentToolInput<"turnIntoNotes">,
  deps: ChatToolDeps,
  findNotes = turnClipIntoNotes,
): Promise<Record<string, unknown>> {
  const before = deps.getStore().committed;
  const clipId = resolveAudioClipId(before, explicitClipId);
  const clip = clipId && findAudioClipById(before, clipId);
  if (!clip) {
    return {
      ok: false,
      error: "Select exactly one audio clip, or pass the clipId of an audio clip.",
    };
  }

  const generation = deps.getProjectGeneration();
  // Lets Stop, which ends everything that is tracked, also end this.
  const requestId = crypto.randomUUID();
  trackMusicRequest(requestId);
  let heard: Awaited<ReturnType<typeof findNotes>>;
  let isStopped: boolean;
  try {
    heard = await findNotes(clip, before.tempo);
    isStopped = !isMusicRequestTracked(requestId);
  } finally {
    untrackMusicRequest(requestId);
  }
  if (isStopped) return { status: "cancelled", reason: "The user stopped it. Nothing was added." };
  if (!heard) {
    return {
      ok: false,
      error: "No melody was heard in that clip. It needs one voice or instrument at a time, without other music behind it.",
    };
  }
  const { committed } = deps.getStore();
  if (deps.getProjectGeneration() !== generation || !notesStillFit(clip, before.tempo, committed)) {
    return { status: "cancelled", reason: "The clip or the tempo changed while Composer was listening." };
  }
  if (!hasRoomForTrack(committed)) return { ok: false, error: TRACK_LIMIT_MESSAGE };

  const original = committed.tracks.find(({ id }) => id === clip.trackId)!;
  // Solo wins over mute, so the notes take it over to be heard.
  const isSoloed =
    original.solo || committed.groups.some(({ id, solo }) => solo && id === original.groupId);
  const title = shortName(name ?? "") || heard.name;
  const track = {
    ...heard,
    name: title,
    solo: isSoloed,
    ...(instrument && { instrumentId: instrument }),
    clips: heard.clips.map((notes) => ({ ...notes, name: title })),
  };
  // Muting takes the whole track, so other music on it has to stay.
  const mutesOriginal = !keepOriginal && original.clips.length === 1;
  const patches: ProjectPatch[] = [
    { type: "addMidiTrack", track },
  ];
  if (mutesOriginal) {
    patches.push(
      { type: "setTrackMute", trackId: original.id, mute: true },
      { type: "setTrackSolo", trackId: original.id, solo: false },
    );
  }
  deps.dispatch({ type: "COMMIT_PATCHES", patches });
  return {
    ok: true,
    track: { id: track.id, name: title, instrument: track.instrumentId },
    clipId: track.clips[0]!.id,
    noteCount: track.clips[0]!.notes.length,
    original: {
      trackId: original.id,
      name: original.name,
      isMuted: mutesOriginal || original.mute,
    },
    note: ACCURACY_NOTE,
  };
}
