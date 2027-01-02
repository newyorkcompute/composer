import type { UIMessage } from "ai";
import { z } from "zod";

import { withTempo, type Project, type Track } from "@composer/song";
import { isSameData } from "@composer/song/same-data";
import { restoreTrack, type RestoreTrackProblem } from "@composer/song/restore-track";
import { scaleLabel } from "@composer/song/scale-labels";
import { toolNameOfPart } from "@/lib/agent/tool-parts";

const trackEditSchema = z.object({
  id: z.string(),
  /**
   * `followed` is for a track that only went along with a change of the whole song, such as its
   * tempo. Restoring it would change nothing, or put it out of place.
   */
  kind: z.enum(["edited", "added", "followed"]),
  /** Tells the track as the tool left it from any later version. */
  state: z.string(),
});
const trackEditsSchema = z.object({ trackEdits: z.array(trackEditSchema) });

/** What a tool did to one track, kept in its result. */
export type TrackEdit = z.infer<typeof trackEditSchema>;

const GONE = "gone";

/** Plain data as text that is the same whatever the order of its keys, without undefined values. */
function stableText(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item).sort(([left], [right]) => (left < right ? -1 : 1)),
        )
      : item,
  );
}

/** Short, because the model reads it with the rest of a tool's result. */
function trackState(track: Track | undefined): string {
  if (!track) return GONE;
  // FNV-1a. It only has to tell versions of one track apart.
  let hash = 0x811c9dc5;
  for (const char of stableText(track)) {
    hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/** The tracks that one edit changed, added or removed. */
export function findTrackEdits(before: Project, after: Project): TrackEdit[] {
  if (before.tracks === after.tracks) return [];
  const now = new Map(after.tracks.map((track) => [track.id, track]));
  const old = new Map(before.tracks.map((track) => [track.id, track]));
  const atNewTempo =
    before.tempo === after.tempo
      ? old
      : new Map(withTempo(before, after.tempo).tracks.map((track) => [track.id, track]));
  const haveBarsMoved = before.barOrderId !== after.barOrderId;
  return [...new Set([...old.keys(), ...now.keys()])].flatMap((id): TrackEdit[] => {
    const track = now.get(id);
    if (track === old.get(id) || isSameData(track, old.get(id))) return [];
    const state = trackState(track);
    if (!old.has(id)) return [{ id, kind: "added", state }];
    const hasFollowed = haveBarsMoved || isSameData(track, atNewTempo.get(id));
    return [{ id, kind: hasFollowed ? "followed" : "edited", state }];
  });
}

/** The latest state of each track, and every kind of edit it had, in one list. */
export function mergeTrackEdits(edits: readonly TrackEdit[]): TrackEdit[] {
  const merged = new Map<string, TrackEdit>();
  for (const edit of edits) {
    const kind = merged.get(edit.id)?.kind;
    merged.set(edit.id, { ...edit, kind: kind && kind !== "followed" ? kind : edit.kind });
  }
  return [...merged.values()];
}

/** The tracks from before a reply that it changed. Older saved chats don't say. */
export function restorableTracks(reply: UIMessage): TrackEdit[] {
  const edits = reply.parts.flatMap((part) => {
    if (toolNameOfPart(part) === null || !("output" in part)) return [];
    return trackEditsSchema.safeParse(part.output).data?.trackEdits ?? [];
  });
  return mergeTrackEdits(edits).filter(({ kind }) => kind === "edited");
}

/** The user's message that a reply answers. */
export function requestIdOf(messages: readonly UIMessage[], reply: UIMessage): string | undefined {
  return messages.slice(0, messages.indexOf(reply)).findLast(({ role }) => role === "user")?.id;
}

/** A track that a reply changed, as the menu offers it. */
export interface TrackRestore {
  trackId: string;
  name: string;
  /** What else it does, or why it can't be done. */
  note?: string;
  canRestore: boolean;
}

const PROBLEMS: Record<Exclude<RestoreTrackProblem, "missing" | "unchanged">, string> = {
  locked: "Locked. Unlock it first.",
  "bars-moved": "The song’s bars have been rearranged since.",
  "clips-moved": "Its clips have moved to or from another track since.",
  "too-many-tracks": "The song has no room for another track.",
  "too-many-takes": "A clip has no room for both its old takes and those added since.",
};

/** What restoring each track does to the song now. Leaves out those that are back already. */
export function planTrackRestores(
  now: Project,
  then: Project,
  edits: readonly TrackEdit[],
): TrackRestore[] {
  return edits.flatMap(({ id, state }): TrackRestore[] => {
    const result = restoreTrack(now, then, id);
    const current = now.tracks.find((track) => track.id === id);
    const name = (current ?? then.tracks.find((track) => track.id === id))?.name ?? "";
    if ("problem" in result) {
      const { problem } = result;
      if (problem === "missing" || problem === "unchanged") return [];
      return [{ trackId: id, name, note: PROBLEMS[problem], canRestore: false }];
    }
    const notes = [
      ...(current && trackState(current) !== state ? ["Later changes to it are undone too."] : []),
      ...(result.isInOldKey ? [`It comes back in the old key, ${then.key} ${scaleLabel(then.scale)}.`] : []),
    ];
    return [{ trackId: id, name, canRestore: true, ...(notes.length > 0 && { note: notes.join(" ") }) }];
  });
}
