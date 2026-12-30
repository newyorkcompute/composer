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
  type ProjectStore,
} from "@composer/song";
import { songEndBeat } from "@composer/song/song-end";
import { heardProject } from "@/lib/audio/heard-project";
import { useArrangementSession } from "./useArrangementSession";
import { useProjectContent } from "./useProjectStore";

export function usePlayback() {
  const { project: savedProject, store } = useProjectContent();
  const { cycleEnabled, cycleRange, clipHeardAsRecorded, heardPart, forgetHeardPart, seek } =
    useArrangementSession();
  const project = useMemo(
    () => heardProject(savedProject, { clipHeardAsRecorded, heardPart: null }),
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
  const heard = useMemo(
    () => heardProject(savedProject, { clipHeardAsRecorded, heardPart }),
    [clipHeardAsRecorded, heardPart, savedProject],
  );
  const heardRef = useRef(heard);
  useLayoutEffect(() => {
    heardRef.current = heard;
  });

  useEffect(() => {
    return audioEngine.subscribe((snapshot) => {
      setState((prev) => (prev === snapshot.state ? prev : snapshot.state));
    });
  }, []);

  useEffect(() => {
    void audioEngine.loadProject(heardRef.current);
  }, [clipHeardAsRecorded, contentLoadKey, heardPart]);

  useEffect(() => {
    audioEngine.applyMix(heardRef.current);
  }, [mixLoadKey]);

  useEffect(() => {
    if (heardPart) audioEngine.setCycleConfig(false, null);
    else audioEngine.setCycleConfig(cycleEnabled, cycleRange);
  }, [cycleEnabled, cycleRange, heardPart]);

  const play = useCallback((countInBeats = 0) => {
    forgetHeardPart();
    // Playback ends by itself at the end of the project, with nothing left to play or record over.
    const projectEnd = barsToBeats(project.lengthBars, project.timeSignature);
    if (audioEngine.getCurrentBeat() >= projectEnd) seek(0);
    const fromBeat = resolveTransportPlayStartBeat(
      audioEngine.getCurrentBeat(),
      cycleEnabled,
      cycleRange,
    );
    return audioEngine.play(project, fromBeat, countInBeats);
  }, [project, cycleEnabled, cycleRange, forgetHeardPart, seek]);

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
        seek(startedFromRef.current);
      }
      return;
    }
    startedFromRef.current = resolveTransportPlayStartBeat(
      audioEngine.getCurrentBeat(),
      cycleEnabled,
      cycleRange,
    );
    void play();
  }, [project, cycleEnabled, cycleRange, play, seek]);

  return {
    state,
    play,
    stop,
    toggle,
    seek,
    isPlaying: state === "playing",
  };
}
