"use client";

import { useEffect, useRef, useState, useCallback, useMemo, useLayoutEffect } from "react";
import { resolveTransportPlayStartBeat } from "@/lib/audio/playback-cycle";
import {
  audioEngine,
  type PlaybackState,
} from "@/lib/audio/audio-engine";
import {
  barsToBeats,
  projectPlaybackContentLoadKey,
  projectPlaybackMixLoadKey,
  withRecordedTiming,
  type ProjectStore,
} from "@composer/song";
import { songEndBeat } from "@composer/song/song-end";
import { useArrangementSession } from "./useArrangementSession";
import { useProjectContent } from "./useProjectStore";

export function usePlayback() {
  const { project: savedProject, store } = useProjectContent();
  const { cycleEnabled, cycleRange, clipHeardAsRecorded } = useArrangementSession();
  const project = useMemo(
    () =>
      clipHeardAsRecorded === null
        ? savedProject
        : withRecordedTiming(savedProject, clipHeardAsRecorded),
    [clipHeardAsRecorded, savedProject],
  );
  const [state, setState] = useState<PlaybackState>("stopped");

  const { committed, preview } = store;
  const contentLoadKey = useMemo(
    () =>
      projectPlaybackContentLoadKey({
        committed,
        preview,
      } as ProjectStore),
    [committed, preview],
  );
  const mixLoadKey = useMemo(
    () => projectPlaybackMixLoadKey({ committed, preview } as ProjectStore),
    [committed, preview],
  );
  const projectRef = useRef(project);
  useLayoutEffect(() => {
    projectRef.current = project;
  });

  useEffect(() => {
    return audioEngine.subscribe((snapshot) => {
      setState((prev) => (prev === snapshot.state ? prev : snapshot.state));
    });
  }, []);

  useEffect(() => {
    void audioEngine.loadProject(projectRef.current);
  }, [clipHeardAsRecorded, contentLoadKey]);

  useEffect(() => {
    audioEngine.applyMix(projectRef.current);
  }, [mixLoadKey]);

  useEffect(() => {
    audioEngine.setCycleConfig(cycleEnabled, cycleRange);
  }, [cycleEnabled, cycleRange]);

  const play = useCallback((countInBeats = 0) => {
    const fromBeat = resolveTransportPlayStartBeat(
      audioEngine.getCurrentBeat(),
      cycleEnabled,
      cycleRange,
    );
    return audioEngine.play(project, fromBeat, countInBeats);
  }, [project, cycleEnabled, cycleRange]);

  const stop = useCallback(() => {
    audioEngine.stop();
  }, []);

  /** Set by `toggle`, to return there from the silence after the song. */
  const startedFromRef = useRef(0);

  /** The Play button and Space. */
  const toggle = useCallback(() => {
    if (audioEngine.isPlaying()) {
      audioEngine.stop();
      const songEnd = songEndBeat(project);
      if (startedFromRef.current < songEnd && audioEngine.getCurrentBeat() >= songEnd) {
        audioEngine.seek(startedFromRef.current);
      }
      return;
    }
    // Playback ends by itself at the end of the project, with nothing left to play.
    const projectEnd = barsToBeats(project.lengthBars, project.timeSignature);
    if (audioEngine.getCurrentBeat() >= projectEnd) audioEngine.seek(0);
    startedFromRef.current = resolveTransportPlayStartBeat(
      audioEngine.getCurrentBeat(),
      cycleEnabled,
      cycleRange,
    );
    void play();
  }, [project, cycleEnabled, cycleRange, play]);

  const seek = useCallback(
    (beat: number) => {
      audioEngine.seek(beat);
    },
    [],
  );

  return {
    state,
    play,
    stop,
    toggle,
    seek,
    isPlaying: state === "playing",
  };
}
