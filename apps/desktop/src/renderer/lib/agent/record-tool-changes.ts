import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { findTrackEdits, mergeTrackEdits, type TrackEdit } from "@/lib/agent/track-edits";
import { describeWrittenPart } from "@/lib/agent/written-part";
import { resolveProject, type AudioClip, type MidiClip, type Project } from "@composer/song";
import { isSameData } from "@composer/song/same-data";
import { describeProjectChanges } from "@composer/song/describe-changes";

/** One request can touch hundreds of clips, and the model reads this too. */
const MAX_CHANGES = 12;
const MAX_WRITTEN_CLIPS = 32;

const clipSounds = ({ tracks }: Project): Map<string, unknown> => {
  const clips = tracks.flatMap((track): readonly (MidiClip | AudioClip)[] => track.clips);
  return new Map(clips.map((clip) => [clip.id, "notes" in clip ? clip.notes : clip.assetPath]));
};

/** A change too small to describe still counts. What is selected does not. */
const hasOtherSong = (before: Project, after: Project) =>
  !isSameData({ ...before, selection: null }, { ...after, selection: null });

/** The clips that are new or have other notes or audio, so that the user can listen to them. */
function findWrittenClips(before: Project, after: Project): string[] {
  const old = clipSounds(before);
  return [...clipSounds(after)]
    .filter(([id, sound]) => !old.has(id) || !isSameData(old.get(id), sound))
    .map(([id]) => id);
}

/**
 * Runs a tool and adds to its result what it changed in the song. Looks only at the
 * tool's own dispatches, since the user can keep editing while a slow tool works.
 */
export async function recordToolChanges(
  deps: ChatToolDeps,
  runTool: (deps: ChatToolDeps) => Promise<Record<string, unknown>>,
): Promise<Record<string, unknown>> {
  const changes: string[] = [];
  const writtenClipIds = new Set<string>();
  const trackEdits: TrackEdit[] = [];
  let changedSong = false;
  const output = await runTool({
    ...deps,
    dispatch: (action) => {
      const before = resolveProject(deps.getStore());
      deps.dispatch(action);
      const after = resolveProject(deps.getStore());
      changedSong ||= hasOtherSong(before, after);
      changes.push(...describeProjectChanges(before, after));
      trackEdits.push(...findTrackEdits(before, after));
      for (const id of findWrittenClips(before, after)) writtenClipIds.add(id);
    },
  });
  if (!changedSong) return output;
  const edited = trackEdits.length > 0 && { trackEdits: mergeTrackEdits(trackEdits) };
  if (changes.length === 0) return { ...output, changedSong, ...edited };
  const wrote = describeWrittenPart(resolveProject(deps.getStore()), [...writtenClipIds]);
  const hidden = changes.length - MAX_CHANGES;
  return {
    ...output,
    changedSong,
    ...edited,
    changes:
      hidden > 0 ? [...changes.slice(0, MAX_CHANGES), `and ${hidden} more`] : changes,
    ...(wrote && { wrote }),
    ...(writtenClipIds.size > 0 && {
      writtenClipIds: [...writtenClipIds].slice(-MAX_WRITTEN_CLIPS),
    }),
  };
}
