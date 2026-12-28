"use client";

import { useCallback, useLayoutEffect, useRef } from "react";
import { clipOnKeysTrack, clipsOnPadsTrack } from "@/lib/editor/sampler-tracks";
import type { AudioClip, MidiTrack, Project, TrackId } from "@composer/song";
import { useProjectStore } from "./useProjectStore";

/** Adds tracks that play audio clips from the keys or drum pads, each in one undo step. */
export function useSamplerTracks(reportProblem: (text: string, project: Project) => void) {
  const { project, dispatch, projectGeneration } = useProjectStore();
  const latest = useRef({ project, projectGeneration });
  useLayoutEffect(() => {
    latest.current = { project, projectGeneration };
  });

  const addTrack = useCallback(
    async (
      makeTrack: (tempoBpm: number) => Promise<MidiTrack>,
      afterTrackId: TrackId,
    ) => {
      const before = latest.current;
      try {
        const track = await makeTrack(before.project.tempo);
        // Another song may have been opened while the audio was being read.
        if (latest.current.projectGeneration !== before.projectGeneration) return;
        dispatch({ type: "ADD_MIDI_TRACK", track, afterTrackId });
        dispatch({
          type: "SET_SELECTION",
          selection: {
            ...latest.current.project.selection,
            trackIds: [track.id],
            clipIds: track.clips.map(({ id }) => id),
            noteIds: [],
          },
        });
      } catch {
        reportProblem("Could not read this clip's audio", latest.current.project);
      }
    },
    [dispatch, reportProblem],
  );

  return {
    playOnKeys: useCallback(
      (clip: AudioClip) => addTrack((tempoBpm) => clipOnKeysTrack(clip, tempoBpm), clip.trackId),
      [addTrack],
    ),
    /** Gives every hit of the clips its own pad. */
    playOnPads: useCallback(
      async (clips: readonly AudioClip[]) => {
        const last = clips.at(-1);
        if (last) await addTrack((tempoBpm) => clipsOnPadsTrack(clips, tempoBpm), last.trackId);
      },
      [addTrack],
    ),
  };
}
