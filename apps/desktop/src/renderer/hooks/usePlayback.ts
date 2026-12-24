"use client";

import { useEffect, useRef, useState, useCallback, useMemo, useLayoutEffect } from "react";
import { resolveTransportPlayStartBeat } from "@/lib/audio/playback-cycle";
import {
  playbackEngine,
  type PlaybackState,
} from "@/lib/audio/playback-engine";
import {
  projectPlaybackContentLoadKey,
  projectPlaybackMixLoadKey,
  withRecordedTiming,
  type ProjectStore,
} from "@composer/song";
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
    seek,
    isPlaying: state === "playing",
  };
}
