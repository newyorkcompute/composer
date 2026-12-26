import { moveToKey } from "@composer/song";
import type { AgentToolInput } from "@composer/assistant/agent-tools";
import type { ChatToolDeps } from "./chat-tool-deps";

/** Change the song's key, and say how the music moved with it. */
export function runSetKey(
  { key, scale, moveMusic = true, drumTrackIds }: AgentToolInput<"setKey">,
  { getStore, dispatch }: Pick<ChatToolDeps, "getStore" | "dispatch">,
) {
  const { committed } = getStore();
  const target = { key: key ?? committed.key, scale: scale ?? committed.scale };
  if (!moveMusic) {
    dispatch({ type: "COMMIT_PATCHES", patches: [{ type: "setKey", ...target }] });
    return { ok: true, ...target, note: "Only the name of the key changed, not the music." };
  }
  const change = { ...target, drumTrackIds };
  const { semitones, notesChangedScale, drumTracks } = moveToKey(committed, change);
  dispatch({ type: "MOVE_TO_KEY", ...change });
  return {
    ok: true,
    ...target,
    movedSemitones: semitones,
    leftAlone: drumTracks.map(({ name }) => name),
    note: movedNote(scale !== undefined && scale !== committed.scale, notesChangedScale),
  };
}

function movedNote(isNewScale: boolean, notesChangedScale: boolean): string {
  if (!isNewScale) return "Notes and audio moved to the new key.";
  return notesChangedScale
    ? "The notes changed scale, so chords went from major to minor or back."
    : "The song has audio, which cannot change scale. Everything moved together to where its notes fit the new key, so it can still sound like the old scale. Tell the user.";
}
