"use client";

import { barBeats } from "@composer/song/time-signature";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { ClipTiming } from "@composer/song/clip-timing-schema";
import { MAX_PITCH_SEMITONES } from "@composer/song/project-file";
import { cachedSourceDurationBeats } from "@/lib/editor/cached-source-duration";
import {
  buildSlicePatches,
  gridCutBeats,
  hitCutBeats,
  type AudioClipTarget,
  type SlicePatchesResult,
} from "@/lib/editor/audio-clip-slice";
import { snapBeatsForMode } from "@composer/song/clip-edit";
import {
  isPreviewOnlyClip,
  reverseAudioClip,
  type AudioClip,
  type ClipId,
  type Project,
  type ProjectStore,
} from "@composer/song";
import { useArrangementSession } from "./useArrangementSession";
import { useProjectStore } from "./useProjectStore";
import { useSamplerTracks } from "./useSamplerTracks";
import { useSplitStems } from "./useSplitStems";
import { useTurnIntoNotes } from "./useTurnIntoNotes";

const SLICE_PROBLEMS = {
  "no-cuts": "Nothing to slice there",
  "too-many-clips": "Too many slices for one track. Trim the clip or use a wider grid.",
};

/** The clip, or the whole selection when the clip is part of it. */
function editTargets(
  project: Project,
  store: ProjectStore,
  clipId: ClipId,
): AudioClipTarget[] {
  const { clipIds } = project.selection;
  const ids = new Set(clipIds.includes(clipId) ? clipIds : [clipId]);
  return project.tracks.flatMap((track) =>
    track.kind === "audio"
      ? track.clips
          .filter(
            ({ id, locked }) =>
              ids.has(id) && !locked && !isPreviewOnlyClip(store, track.id, id),
          )
          .map((clip) => ({ track, clip }))
      : [],
  );
}

function reverse(clip: AudioClip, tempoBpm: number): AudioClip {
  return reverseAudioClip(clip, cachedSourceDurationBeats(clip, tempoBpm));
}

function shiftPitch(clip: AudioClip, semitones: number): AudioClip {
  const pitch = Math.max(
    -MAX_PITCH_SEMITONES,
    Math.min(MAX_PITCH_SEMITONES, (clip.pitchSemitones ?? 0) + semitones),
  );
  return { ...clip, pitchSemitones: pitch === 0 ? undefined : pitch };
}

/** Edits that chop up audio clips. Each is one undo step and leaves the file alone. */
export function useAudioClipEdits() {
  const { project, store, dispatch } = useProjectStore();
  const { snapMode } = useArrangementSession();
  const latest = useRef({ project, store });
  useLayoutEffect(() => {
    latest.current = { project, store };
  });
  /** Shown until the next change to the project or selection. */
  const [problem, setProblem] = useState<{ text: string; project: Project } | null>(
    null,
  );
  const reportProblem = useCallback(
    (text: string, project: Project) => setProblem({ text, project }),
    [],
  );
  const { turnIntoNotes, isFindingNotes } = useTurnIntoNotes(reportProblem);
  const separateStems = useSplitStems(reportProblem);
  const { playOnKeys, playOnPads } = useSamplerTracks(reportProblem);

  const updateClips = useCallback(
    (clipId: ClipId, update: (clip: AudioClip, tempoBpm: number) => AudioClip) => {
      const { project, store } = latest.current;
      const patches = editTargets(project, store, clipId).map(({ track, clip }) => ({
        type: "replaceAudioClip" as const,
        trackId: track.id,
        clipId: clip.id,
        clip: update(clip, project.tempo),
      }));
      if (patches.length > 0) dispatch({ type: "COMMIT_PATCHES", patches });
    },
    [dispatch],
  );

  const commitSlices = useCallback(
    (result: SlicePatchesResult) => {
      const { project } = latest.current;
      if (!result.ok) {
        reportProblem(SLICE_PROBLEMS[result.reason], project);
        return;
      }
      dispatch({ type: "COMMIT_PATCHES", patches: result.patches });
      // Only one slice, so that dragging any of them moves it alone.
      dispatch({
        type: "SET_SELECTION",
        selection: {
          ...project.selection,
          clipIds: [result.firstClipId],
          noteIds: [],
        },
      });
    },
    [dispatch, reportProblem],
  );

  const gridBeats = snapBeatsForMode(snapMode, barBeats(project.timeSignature));
  const sliceOnGrid = useCallback(
    (clipId: ClipId) => {
      if (gridBeats === null) return;
      const { project, store } = latest.current;
      const targets = editTargets(project, store, clipId).map((target) => ({
        ...target,
        cutBeats: gridCutBeats(target.clip, gridBeats),
      }));
      commitSlices(buildSlicePatches(targets, project.tempo));
    },
    [commitSlices, gridBeats],
  );

  const sliceAtHits = useCallback(
    async (clipId: ClipId) => {
      const { project, store } = latest.current;
      try {
        const targets = await Promise.all(
          editTargets(project, store, clipId).map(async (target) => ({
            ...target,
            cutBeats: await hitCutBeats(target.clip, project.tempo),
          })),
        );
        // The hits were found for the project as it was.
        if (latest.current.project !== project) return;
        commitSlices(buildSlicePatches(targets, project.tempo));
      } catch {
        reportProblem("Could not read this clip's audio", latest.current.project);
      }
    },
    [commitSlices, reportProblem],
  );

  return {
    snapMode,
    sliceAtHits,
    sliceOnGrid,
    toggleReverse: useCallback((clipId: ClipId) => updateClips(clipId, reverse), [updateClips]),
    shiftPitch: useCallback(
      (clipId: ClipId, semitones: number) =>
        updateClips(clipId, (clip) => shiftPitch(clip, semitones)),
      [updateClips],
    ),
    setGain: useCallback(
      (clipId: ClipId, gain: number) => updateClips(clipId, (clip) => ({ ...clip, gain })),
      [updateClips],
    ),
    /** Move hits of a clip's recording, or put every hit back with undefined. */
    setTiming: useCallback(
      (clipId: ClipId, timing: ClipTiming | undefined) =>
        updateClips(clipId, (clip) => ({ ...clip, timing })),
      [updateClips],
    ),
    turnIntoNotes,
    playOnKeys,
    playOnPads: useCallback(
      (clipId: ClipId) => {
        const { project, store } = latest.current;
        return playOnPads(editTargets(project, store, clipId).map(({ clip }) => clip));
      },
      [playOnPads],
    ),
    separateStems,
    isFindingNotes,
    /** What the last edit has to say, or null. */
    status: isFindingNotes
      ? "Finding the notes…"
      : problem?.project === project
        ? problem.text
        : null,
  };
}

export type AudioClipEdits = ReturnType<typeof useAudioClipEdits>;
