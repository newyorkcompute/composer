"use client";

import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { playbackEngine, type PlaybackSnapshot } from "@/lib/audio/playback-engine";
import { projectPlaybackFingerprint } from "@/lib/project";
import { useProjectStore } from "./useProjectStore";

export function usePlayback() {
  const { project, store } = useProjectStore();
  const [snapshot, setSnapshot] = useState<PlaybackSnapshot>({
    state: "stopped",
    currentBeat: 0,
  });

  const contentFingerprint = useMemo(
    () => projectPlaybackFingerprint(store),
    [store],
  );
  const prevFingerprintRef = useRef(contentFingerprint);

  useEffect(() => {
    return playbackEngine.subscribe(setSnapshot);
  }, []);

  useEffect(() => {
    void playbackEngine.loadProject(project);
  }, [project]);

  useEffect(() => {
    if (prevFingerprintRef.current === contentFingerprint) return;
    prevFingerprintRef.current = contentFingerprint;
    if (snapshot.state === "playing") {
      playbackEngine.stop();
    }
  }, [contentFingerprint, snapshot.state]);

  const play = useCallback(() => {
    void playbackEngine.play(project, snapshot.currentBeat);
  }, [project, snapshot.currentBeat]);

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
    ...snapshot,
    play,
    stop,
    seek,
    isPlaying: snapshot.state === "playing",
  };
}
