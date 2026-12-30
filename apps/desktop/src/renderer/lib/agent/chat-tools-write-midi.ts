import { barBeats } from "@composer/song/time-signature";
import type { InstrumentId } from "@composer/song/instrument-ids";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { missingPlugin } from "@/lib/agent/chat-tools-instrument";
import { plugins } from "@/lib/audio/plugins";
import { countFeature } from "@/lib/count-feature";
import { parseNoteText } from "@/lib/music/note-text";
import { shortName } from "@/lib/music/short-name";
import {
  applyPatches,
  barRangeToBeatRange,
  createClipId,
  createEmptyMidiTrack,
  createNoteId,
  resolveProject,
  type BarRange,
  type MidiClip,
  type MidiTrack,
  type PreviewTake,
  type Project,
  type ProjectPatch,
} from "@composer/song";
import {
  buildAffectedMidiClips,
  buildFollowUpScope,
} from "@composer/song/apply-midi-selection";
import { mergeIntoPreview } from "@composer/song/preview-transaction";

const MAX_PART_BARS = 128;

const MIDI_NOTE =
  "The part is on the timeline, with Undo. To refine it, call editNotes with its clipId.";

export type WriteMidiInput = {
  part: string;
  notes: string;
  instrument: InstrumentId;
  plugin?: string;
  barRange: BarRange;
  patternBars?: number;
  trackId?: string;
};

/** Adds the notes the assistant wrote, after checking them. */
export function runWriteMidi(
  input: WriteMidiInput,
  deps: ChatToolDeps,
): Record<string, unknown> {
  const store = deps.getStore();
  // Includes parts written earlier in the same turn, which are still staged.
  const project = resolveProject(store);
  const { barRange } = input;
  const name = shortName(input.part) || "MIDI";
  const bars = barRange.endBar - barRange.startBar;
  if (bars > MAX_PART_BARS || barRange.startBar > project.lengthBars) {
    return {
      ok: false,
      error: `A part can be up to ${MAX_PART_BARS} bars and must start inside the project, which has ${project.lengthBars} bars, or right after it.`,
    };
  }

  const { startBeat, endBeat } = barRangeToBeatRange(
    barRange.startBar,
    barRange.endBar,
    project.timeSignature,
  );
  const lengthBeats = endBeat - startBeat;
  const written = parseNoteText(input.notes, {
    patternBeats:
      Math.min(input.patternBars ?? bars, bars) * barBeats(project.timeSignature),
    lengthBeats,
  });
  if (!written.ok) {
    return { ok: false, error: `${written.error} Nothing was added. Fix the notes and try again.` };
  }

  const target = resolveTarget(project, { ...input, part: name }, startBeat, lengthBeats);
  if ("error" in target) return { ok: false, error: target.error };
  const { track, isNew, replaces } = target;

  const clip: MidiClip = {
    id: createClipId("midi"),
    trackId: track.id,
    name,
    startBeat,
    durationBeats: lengthBeats,
    locked: false,
    ...(replaces?.color ? { color: replaces.color } : {}),
    notes: written.notes.map((note) => ({
      ...note,
      id: createNoteId(),
      startBeat: note.startBeat + startBeat,
    })),
  };
  const patches: ProjectPatch[] = [
    ...(barRange.endBar > project.lengthBars
      ? [{ type: "extendProject" as const, lengthBars: barRange.endBar }]
      : []),
    ...(isNew ? [{ type: "addMidiTrack" as const, track }] : []),
    replaces
      ? { type: "replaceMidiClip", trackId: track.id, clipId: replaces.id, clip }
      : { type: "addMidiClip", trackId: track.id, clip },
  ];
  const take: PreviewTake = {
    id: `take-${clip.id}`,
    name,
    description: `MIDI for bars ${barRange.startBar + 1}–${barRange.endBar}`,
    patches,
  };
  deps.dispatch({
    type: "START_PREVIEW",
    transaction: mergeIntoPreview(store, { takes: [take], activeTakeId: take.id }),
  });
  if (isNew && track.plugin) countFeature("instrument plugin");

  const affectedClips = buildAffectedMidiClips(patches, applyPatches(project, patches));
  return {
    status: "midi-added",
    tool: "writeMidi",
    barRange,
    track: { id: track.id, name: track.name, isNew },
    noteCount: clip.notes.length,
    affectedClips,
    followUpScope: buildFollowUpScope(affectedClips),
    note: MIDI_NOTE,
  };
}

type Target = { track: MidiTrack; isNew: boolean; replaces?: MidiClip };

function resolveTarget(
  project: Project,
  { trackId, part, instrument, plugin }: WriteMidiInput,
  startBeat: number,
  lengthBeats: number,
): Target | { error: string } {
  if (!trackId) {
    if (plugin && !plugins.find(plugin, "instrument")) return { error: missingPlugin(plugin, "instrument") };
    return {
      track: {
        ...createEmptyMidiTrack(part),
        instrumentId: instrument,
        ...(plugin && { plugin: { name: plugin } }),
      },
      isNew: true,
    };
  }
  const track = project.tracks.find(({ id }) => id === trackId);
  if (track?.kind !== "midi") {
    return {
      error: "There is no MIDI track with that id. Leave out trackId to put the part on a new track.",
    };
  }
  const overlapping = track.clips.filter(
    (clip) =>
      clip.startBeat < startBeat + lengthBeats &&
      clip.startBeat + clip.durationBeats > startBeat,
  );
  if (overlapping.length === 0) return { track, isNew: false };
  const [clip] = overlapping;
  if (
    overlapping.length === 1 &&
    clip.startBeat === startBeat &&
    clip.durationBeats === lengthBeats
  ) {
    if (clip.locked) {
      return {
        error: `"${clip.name}" is locked. Ask the user to unlock it, or leave out trackId to put the part on a new track.`,
      };
    }
    return { track, isNew: false, replaces: clip };
  }
  const beatsPerBar = barBeats(project.timeSignature);
  const spans = overlapping
    .map(
      ({ startBeat: start, durationBeats }) =>
        `${start / beatsPerBar}–${(start + durationBeats) / beatsPerBar}`,
    )
    .join(", ");
  return {
    error: `"${track.name}" already has notes there, and both would play. To replace a clip, use its exact bars (startBar–endBar: ${spans}). Otherwise pick other bars, or leave out trackId for a new track.`,
  };
}
