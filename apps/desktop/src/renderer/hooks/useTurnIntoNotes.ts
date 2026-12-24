"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { turnClipIntoNotes } from "@/lib/editor/clip-to-notes";
import { findAudioClip, type ClipId, type Project, type TrackId } from "@composer/song";
import { useProjectStore } from "./useProjectStore";

/** Adds a track with the melody of an audio clip, in one undo step. */
export function useTurnIntoNotes(reportProblem: (text: string, project: Project) => void) {
  const { project, dispatch } = useProjectStore();
  const latestProject = useRef(project);
  useLayoutEffect(() => {
    latestProject.current = project;
  });
  const [isFindingNotes, setIsFindingNotes] = useState(false);

  const turnIntoNotes = useCallback(
    async (trackId: TrackId, clipId: ClipId) => {
      const before = latestProject.current;
      const clip = findAudioClip(before, trackId, clipId);
      if (!clip) return;
      setIsFindingNotes(true);
      try {
        const track = await turnClipIntoNotes(clip, before.tempo);
        const now = latestProject.current;
        if (!track) {
          reportProblem("No melody found in this clip", now);
          return;
        }
        const currentClip = findAudioClip(now, trackId, clipId);
        // Undo swaps in copies, so an unchanged clip can still be another object.
        if (
          now.tempo !== before.tempo ||
          JSON.stringify(currentClip) !== JSON.stringify(clip)
        ) {
          reportProblem("The clip or tempo changed, so its notes no longer fit. Try again.", now);
          return;
        }
        dispatch({ type: "ADD_MIDI_TRACK", track, afterTrackId: trackId });
        // Shows the notes, unless something else was picked while they were being found.
        if (now.selection === before.selection) {
          dispatch({
            type: "SET_SELECTION",
            selection: {
              ...now.selection,
              trackIds: [track.id],
              clipIds: track.clips.map(({ id }) => id),
              noteIds: [],
            },
          });
        }
      } catch {
        reportProblem("Could not read this clip's audio", latestProject.current);
      } finally {
        setIsFindingNotes(false);
      }
    },
    [dispatch, reportProblem],
  );

  return { turnIntoNotes, isFindingNotes };
}
