import type { MidiNote, Project } from "@composer/song";
import type { NoteDragMode } from "./piano-roll-note-edit";

/**
 * Track whose instrument plays when auditioning pitches from the piano-roll keyboard.
 *
 * 1. MIDI clip's track when exactly one MIDI clip is selected (piano-roll focus).
 * 2. Otherwise the first selected track that is a MIDI track.
 * 3. Otherwise the first MIDI track in the arrangement.
 */
export function resolvePianoRollAuditionTrackId(
  project: Project,
  selectedClipTrackId: string | null,
): string | null {
  if (selectedClipTrackId) return selectedClipTrackId;

  const trackById = new Map(project.tracks.map((track) => [track.id, track]));
  for (const trackId of project.selection.trackIds) {
    const track = trackById.get(trackId);
    if (track?.kind === "midi") return trackId;
  }

  return project.tracks.find((track) => track.kind === "midi")?.id ?? null;
}

/**
 * Logic Pro–style pitch preview during note move-drags: on each discrete MIDI
 * pitch change, release the previous audition and play the new pitch. No-ops
 * for resize modes, missing notes, or unchanged pitch (e.g. horizontal drag).
 */
export function syncNoteDragPitchAudition(input: {
  mode: NoteDragMode;
  grabbedNoteId: string;
  previewNotes: readonly MidiNote[];
  auditionedPitch: number | null;
  auditionNoteOn?: (pitch: number, velocity: number) => void;
  auditionNoteOff?: (pitch: number) => void;
}): number | null {
  if (input.mode !== "move") return input.auditionedPitch;

  const previewNote = input.previewNotes.find(
    (note) => note.id === input.grabbedNoteId,
  );
  if (!previewNote) return input.auditionedPitch;

  const nextPitch = previewNote.pitch;
  if (nextPitch === input.auditionedPitch) return input.auditionedPitch;

  if (input.auditionedPitch !== null) {
    input.auditionNoteOff?.(input.auditionedPitch);
  }
  input.auditionNoteOn?.(nextPitch, previewNote.velocity);
  return nextPitch;
}