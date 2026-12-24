"use client";

import { useEffect, useRef, useState, useCallback, useMemo, useLayoutEffect } from "react";
import { resolveTransportPlayStartBeat } from "@/lib/audio/playback-cycle";
import {
  playbackEngine,
  type PlaybackState,
} from "@/lib/audio/playback-engine";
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
    () => projectPlaybackMixLoadKey({ committed } as ProjectStore),
    [committed],
  );
  const projectRef = useRef(project);
  useLayoutEffect(() => {
    projectRef.current = project;
  });

  useEffect(() => {
    return playbackEngine.subscribe((snapshot) => {
      setState((prev) => (prev === snapshot.state ? prev : snapshot.state));
    });
  }, []);

  useEffect(() => {
    void playbackEngine.loadProject(projectRef.current);
  }, [clipHeardAsRecorded, contentLoadKey]);

  useEffect(() => {
    playbackEngine.applyMix(projectRef.current);
  }, [mixLoadKey]);

  useEffect(() => {
    playbackEngine.setCycleConfig(cycleEnabled, cycleRange);
  }, [cycleEnabled, cycleRange]);

  const play = useCallback((countInBeats = 0) => {
    const fromBeat = resolveTransportPlayStartBeat(
      playbackEngine.getCurrentBeat(),
      cycleEnabled,
      cycleRange,
    );
    return playbackEngine.play(project, fromBeat, countInBeats);
  }, [project, cycleEnabled, cycleRange]);

  const stop = useCallback(() => {
    playbackEngine.stop();
  }, []);

  /** Set by `toggle`, to return there from the silence after the song. */
  const startedFromRef = useRef(0);

  /** The Play button and Space. */
  const toggle = useCallback(() => {
    if (playbackEngine.isPlaying()) {
      playbackEngine.stop();
      const songEnd = songEndBeat(project);
      if (startedFromRef.current < songEnd && playbackEngine.getCurrentBeat() >= songEnd) {
        playbackEngine.seek(startedFromRef.current);
      }
      return;
    }
    // Playback ends by itself at the end of the project, with nothing left to play.
    const projectEnd = barsToBeats(project.lengthBars, project.timeSignature);
    if (playbackEngine.getCurrentBeat() >= projectEnd) playbackEngine.seek(0);
    startedFromRef.current = resolveTransportPlayStartBeat(
      playbackEngine.getCurrentBeat(),
      cycleEnabled,
      cycleRange,
    );
    void play();
  }, [project, cycleEnabled, cycleRange, play]);

  const seek = useCallback(
    (beat: number) => {
      playbackEngine.seek(beat);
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
