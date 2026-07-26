"use client";

import { useEffect, useRef, useState, useCallback, useMemo, useLayoutEffect } from "react";
import { resolveTransportPlayStartBeat } from "@/lib/audio/playback-cycle";
import {
  playbackEngine,
  type PlaybackState,
} from "@/lib/audio/playback-engine";
import {
  projectPlaybackContentLoadKey,
  projectPlaybackFingerprint,
  projectPlaybackMixLoadKey,
  type ProjectStore,
} from "@/lib/project";
import { useArrangementSession } from "./useArrangementSession";
import { useProjectContent } from "./useProjectStore";

export function usePlayback() {
  const { project, store } = useProjectContent();
  const { cycleEnabled, cycleRange } = useArrangementSession();
  const [state, setState] = useState<PlaybackState>("stopped");

  const contentFingerprint = useMemo(
    () => projectPlaybackFingerprint(store),
    [store],
  );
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
  const prevFingerprintRef = useRef(contentFingerprint);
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
  }, [contentLoadKey]);

  useEffect(() => {
    playbackEngine.applyMix(projectRef.current);
  }, [mixLoadKey]);

  useEffect(() => {
    playbackEngine.setCycleConfig(cycleEnabled, cycleRange);
  }, [cycleEnabled, cycleRange]);

  useEffect(() => {
    if (prevFingerprintRef.current === contentFingerprint) return;
    prevFingerprintRef.current = contentFingerprint;
    if (state === "playing") {
      playbackEngine.stop();
    }
  }, [contentFingerprint, state]);

  const play = useCallback(() => {
    const fromBeat = resolveTransportPlayStartBeat(
      playbackEngine.getCurrentBeat(),
      cycleEnabled,
      cycleRange,
    );
    void playbackEngine.play(project, fromBeat);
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
