"use client";

import { useMemo, useCallback } from "react";
import { beatToPx, PIXELS_PER_BEAT } from "./constants";
import { useProjectStore } from "@/hooks/useProjectStore";
import { createNoteId, findMidiClip, isPreviewOnlyClip, type MidiNote } from "@/lib/project";

const NOTE_HEIGHT = 10;
const LOW_PITCH = 36;
const HIGH_PITCH = 84;
const PITCH_RANGE = HIGH_PITCH - LOW_PITCH;

function pitchToY(pitch: number, height: number): number {
  const norm = (HIGH_PITCH - pitch) / PITCH_RANGE;
  return norm * (height - NOTE_HEIGHT);
}

export function PianoRoll() {
  const { project, store, dispatch } = useProjectStore();

  const selectedClip = useMemo(() => {
    const clipId = project.selection.clipIds[0];
    const trackId = project.selection.trackIds[0];
    if (!clipId || !trackId) return null;
    return findMidiClip(project, trackId, clipId) ?? null;
  }, [project]);

  const isPreviewClip = useMemo(() => {
    const clipId = project.selection.clipIds[0];
    const trackId = project.selection.trackIds[0];
    if (!clipId || !trackId) return false;
    return isPreviewOnlyClip(store, trackId, clipId);
  }, [project.selection.clipIds, project.selection.trackIds, store]);

  const width = selectedClip ? beatToPx(selectedClip.durationBeats) : 400;
  const height = 160;

  const handleNoteClick = useCallback(
    (noteId: string, additive: boolean) => {
      if (!selectedClip) return;
      const noteIds = additive
        ? project.selection.noteIds.includes(noteId)
          ? project.selection.noteIds.filter((id) => id !== noteId)
          : [...project.selection.noteIds, noteId]
        : [noteId];
      dispatch({
        type: "SET_SELECTION",
        selection: { ...project.selection, noteIds },
      });
    },
    [dispatch, project.selection, selectedClip],
  );

  const handleGridClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!selectedClip || isPreviewClip) return;
      const trackId = project.selection.trackIds[0];
      if (!trackId) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const beat = selectedClip.startBeat + x / PIXELS_PER_BEAT;
      const pitch = HIGH_PITCH - Math.round((y / height) * PITCH_RANGE);
      const clampedPitch = Math.max(LOW_PITCH, Math.min(HIGH_PITCH, pitch));
      const snappedBeat = Math.round(beat * 4) / 4;

      const newNote: MidiNote = {
        id: createNoteId(),
        pitch: clampedPitch,
        startBeat: snappedBeat,
        durationBeats: 0.5,
        velocity: 90,
      };

      const notes = [...selectedClip.notes, newNote];
      dispatch({
        type: "COMMIT_PATCHES",
        patches: [
          {
            type: "setMidiClipNotes",
            trackId,
            clipId: selectedClip.id,
            notes,
          },
        ],
      });
      dispatch({
        type: "SET_SELECTION",
        selection: {
          ...project.selection,
          noteIds: [newNote.id],
        },
      });
    },
    [dispatch, project.selection, selectedClip, height, isPreviewClip],
  );

  if (!selectedClip) {
    return (
      <div className="editor-piano-roll editor-piano-roll-empty" role="region" aria-label="Piano roll">
        <p className="text-xs text-muted-foreground">Select a MIDI clip to edit notes</p>
      </div>
    );
  }

  return (
    <div className="editor-piano-roll" role="region" aria-label="Piano roll">
      <div className="editor-piano-roll-header">
        <span className="text-xs font-medium">{selectedClip.name}</span>
        <span className="text-[10px] text-muted-foreground">
          {selectedClip.notes.length} notes
          {isPreviewClip ? " · preview (read-only)" : ""}
        </span>
      </div>
      {isPreviewClip && (
        <p className="px-2 pb-1 text-[10px] text-[var(--yellow)]">
          Apply or reject the preview to edit notes in this clip.
        </p>
      )}
      <div
        className={`editor-piano-roll-grid ${isPreviewClip ? "is-read-only" : ""}`}
        style={{ width: Math.max(width, 300), height }}
        onClick={isPreviewClip ? undefined : handleGridClick}
      >
        {Array.from({ length: Math.ceil(selectedClip.durationBeats) }, (_, i) => (
          <div
            key={i}
            className="editor-piano-roll-beat-line"
            style={{ left: beatToPx(i) }}
          />
        ))}
        {selectedClip.notes.map((note) => {
          const relBeat = note.startBeat - selectedClip.startBeat;
          const isSelected = project.selection.noteIds.includes(note.id);
          return (
            <button
              key={note.id}
              type="button"
              className={`editor-note ${isSelected ? "is-selected" : ""}`}
              style={{
                left: beatToPx(relBeat),
                width: Math.max(beatToPx(note.durationBeats), 6),
                top: pitchToY(note.pitch, height),
                height: NOTE_HEIGHT,
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (!isPreviewClip) handleNoteClick(note.id, e.metaKey || e.ctrlKey);
              }}
              aria-pressed={isSelected}
              aria-label={`Note pitch ${note.pitch}`}
            />
          );
        })}
      </div>
    </div>
  );
}
