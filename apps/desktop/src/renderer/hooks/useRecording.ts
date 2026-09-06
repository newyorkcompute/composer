"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  AudioRecorder,
  AudioRecorderDeviceMissingError,
  AudioRecorderPermissionDeniedError,
} from "@/lib/audio/audio-recorder";
import { isBounceActive } from "@/lib/audio/bounce-lock";
import { setRecordActive, setRecordStopHandler } from "@/lib/audio/record-lock";
import { playbackEngine } from "@/lib/audio/playback-engine";
import { loadAudioDurationBeats } from "@/lib/editor/drop-import-audio";
import {
  cleanupStagedAsset,
} from "@/lib/editor/editor-file-import";
import {
  beginImportBatch,
  bumpProjectGeneration,
  createImportGuard,
  isImportStale,
} from "@/lib/editor/import-guard";
import {
  buildRecordedAudioApply,
  buildRecordedMidiApply,
  resolveRecordingTargetKind,
  resolveRecordingTargetTrackId,
} from "@/lib/editor/record-apply";
import {
  MidiAccessUnavailableError,
  MidiInputRecorder,
} from "@/lib/midi/midi-input-recorder";
import { usePlayback } from "./usePlayback";
import { useProjectStore } from "./useProjectStore";

export type RecordingNotice = {
  kind: "error" | "success";
  message: string;
};

function recordingFileName(): string {
  return `recording-${Date.now()}.wav`;
}

function recordingErrorMessage(error: unknown, kind: "audio" | "midi"): string {
  if (error instanceof AudioRecorderPermissionDeniedError) {
    return "Microphone permission was denied.";
  }
  if (error instanceof AudioRecorderDeviceMissingError) {
    return "No microphone input device is available.";
  }
  if (error instanceof MidiAccessUnavailableError) {
    return "MIDI input is unavailable for recording.";
  }
  if (error instanceof Error) {
    return error.message;
  }
  return kind === "midi" ? "MIDI recording failed." : "Audio recording failed.";
}

export function useRecording(): {
  isRecording: boolean;
  toggleRecording: () => Promise<void>;
  stopRecordingIfActive: () => Promise<boolean>;
  recordingNotice: RecordingNotice | null;
  canRecord: boolean;
} {
  const { project, store, dispatch, projectGeneration, isPreviewActive } =
    useProjectStore();
  const { isPlaying, play, stop: stopPlayback } = usePlayback();
  const [isRecording, setIsRecording] = useState(false);
  const [recordingNotice, setRecordingNotice] = useState<RecordingNotice | null>(
    null,
  );

  const importGuardRef = useRef(createImportGuard());
  const startBeatRef = useRef(0);
  const recordingKindRef = useRef<"audio" | "midi">("audio");
  const targetTrackIdRef = useRef<string | undefined>(undefined);
  const targetSelectionRef = useRef(store.committed.selection);
  const audioRecorderRef = useRef(new AudioRecorder());
  const midiRecorderRef = useRef(
    new MidiInputRecorder(() => playbackEngine.getCurrentBeat()),
  );
  const stagedAssetPathRef = useRef<string | null>(null);
  const importTokenRef = useRef<ReturnType<typeof beginImportBatch>["token"] | null>(
    null,
  );
  const recordingActiveRef = useRef(false);
  const stopInFlightRef = useRef(false);
  const startInFlightRef = useRef(false);

  useLayoutEffect(() => {
    if (importGuardRef.current.projectGeneration !== projectGeneration) {
      importGuardRef.current = bumpProjectGeneration(
        importGuardRef.current,
        projectGeneration,
      );
    }
  }, [projectGeneration]);

  useEffect(() => {
    if (!recordingNotice) return;
    const timeout = window.setTimeout(() => setRecordingNotice(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [recordingNotice]);

  const finishRecording = useCallback(async () => {
    if (stopInFlightRef.current || !recordingActiveRef.current) return;
    stopInFlightRef.current = true;

    const startBeat = startBeatRef.current;
    const kind = recordingKindRef.current;
    const token = importTokenRef.current;
    const preferTrackId = targetTrackIdRef.current;
    const selection = targetSelectionRef.current;
    let stagedAssetPath: string | null = null;

    try {
      if (kind === "audio") {
        const wav = audioRecorderRef.current.stop();
        if (typeof window.composer.files.importAudioData !== "function") {
          throw new Error(
            "Recording needs an app restart (preload out of date). Quit and relaunch Composer.",
          );
        }
        if (!token) {
          throw new Error("Recording session is no longer valid.");
        }

        const imported = await window.composer.files.importAudioData(
          recordingFileName(),
          wav,
          { projectGeneration: token.projectGeneration },
        );
        stagedAssetPath = imported.assetPath;
        stagedAssetPathRef.current = imported.assetPath;

        if (isImportStale(importGuardRef.current, token)) {
          await cleanupStagedAsset(imported.assetPath, token);
          return;
        }

        const durationBeats = await loadAudioDurationBeats(
          imported.url,
          store.committed.tempo,
        );
        const result = buildRecordedAudioApply({
          committed: store.committed,
          imported,
          startBeat,
          durationBeats,
          selection,
          preferTrackId,
        });

        if (isImportStale(importGuardRef.current, token)) {
          await cleanupStagedAsset(imported.assetPath, token);
          return;
        }

        dispatch({ type: "COMMIT_PATCHES", patches: result.patches });
        dispatch({ type: "SET_SELECTION", selection: result.selection });
        stagedAssetPathRef.current = null;
      } else {
        const notes = midiRecorderRef.current.finish();
        const result = buildRecordedMidiApply({
          committed: store.committed,
          notes,
          startBeat,
          selection,
          preferTrackId,
        });

        if (token && isImportStale(importGuardRef.current, token)) {
          return;
        }

        dispatch({ type: "COMMIT_PATCHES", patches: result.patches });
        dispatch({ type: "SET_SELECTION", selection: result.selection });
      }
    } catch (error) {
      if (stagedAssetPath && token) {
        await cleanupStagedAsset(stagedAssetPath, token);
      }
      setRecordingNotice({
        kind: "error",
        message: recordingErrorMessage(error, kind),
      });
    } finally {
      stagedAssetPathRef.current = null;
      importTokenRef.current = null;
      recordingActiveRef.current = false;
      setRecordActive(false);
      setIsRecording(false);
      stopInFlightRef.current = false;
      if (playbackEngine.isPlaying()) {
        stopPlayback();
      }
    }
  }, [dispatch, stopPlayback, store.committed]);

  const startRecording = useCallback(async () => {
    if (
      recordingActiveRef.current ||
      startInFlightRef.current ||
      stopInFlightRef.current ||
      isBounceActive() ||
      isPreviewActive
    ) {
      return;
    }

    startInFlightRef.current = true;
    setRecordingNotice(null);
    const kind = resolveRecordingTargetKind(
      project.tracks,
      project.selection.trackIds,
    );
    recordingKindRef.current = kind;
    targetTrackIdRef.current = resolveRecordingTargetTrackId(
      project.tracks,
      project.selection.trackIds,
    );
    targetSelectionRef.current = {
      ...project.selection,
      trackIds: targetTrackIdRef.current ? [targetTrackIdRef.current] : [],
    };
    startBeatRef.current = playbackEngine.getCurrentBeat();

    const batch = beginImportBatch(importGuardRef.current);
    importGuardRef.current = batch.guard;
    importTokenRef.current = batch.token;

    midiRecorderRef.current = new MidiInputRecorder(() =>
      playbackEngine.getCurrentBeat(),
    );

    try {
      if (kind === "midi") {
        await midiRecorderRef.current.start();
      } else {
        await audioRecorderRef.current.start();
      }
    } catch (error) {
      importTokenRef.current = null;
      startInFlightRef.current = false;
      setRecordingNotice({
        kind: "error",
        message: recordingErrorMessage(error, kind),
      });
      return;
    }

    recordingActiveRef.current = true;
    setRecordActive(true);
    setIsRecording(true);
    startInFlightRef.current = false;
    if (!isPlaying) {
      await play();
    }
  }, [isPlaying, isPreviewActive, play, project.selection, project.tracks]);

  const toggleRecording = useCallback(async () => {
    if (isRecording) {
      await finishRecording();
      return;
    }
    await startRecording();
  }, [finishRecording, isRecording, startRecording]);

  const stopRecordingIfActive = useCallback(async () => {
    if (!recordingActiveRef.current) return false;
    await finishRecording();
    return true;
  }, [finishRecording]);

  useEffect(() => {
    setRecordStopHandler(() => {
      void finishRecording();
    });
    return () => setRecordStopHandler(null);
  }, [finishRecording]);

  return {
    isRecording,
    toggleRecording,
    stopRecordingIfActive,
    recordingNotice,
    canRecord: !isBounceActive() && !isPreviewActive && !isRecording,
  };
}
