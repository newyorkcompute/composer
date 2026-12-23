"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AudioRecorder } from "@/lib/audio/audio-recorder";
import {
  AudioRecorderDeviceMissingError,
  AudioRecorderPermissionDeniedError,
} from "@/lib/audio/microphone";
import { isBounceActive } from "@/lib/audio/bounce-lock";
import { setRecordActive, setRecordStopHandler } from "@/lib/audio/record-lock";
import { playbackEngine, type SongPosition } from "@/lib/audio/playback-engine";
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
  type RecordingKind,
} from "@/lib/editor/record-apply";
import { resolvePianoRollAuditionTrackId } from "@/lib/editor/piano-roll-audition";
import { MidiInputRecorder } from "@/lib/midi/midi-input-recorder";
import { midiKeyboards, MidiKeyboardMissingError } from "@/lib/midi/midi-keyboards";
import { usePlayback } from "./usePlayback";
import { useProjectStore } from "./useProjectStore";

export type RecordingNotice = {
  kind: "error" | "success";
  message: string;
};

function recordingFileName(): string {
  return `recording-${Date.now()}.wav`;
}

function recordingErrorMessage(error: unknown, kind: RecordingKind): string {
  if (error instanceof AudioRecorderPermissionDeniedError) {
    return "Microphone permission was denied.";
  }
  if (error instanceof AudioRecorderDeviceMissingError) {
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return kind === "midi" ? "MIDI recording failed." : "Audio recording failed.";
}

/** `prefersMidi` records the MIDI track the on-screen keyboard plays when no track is selected. */
export function useRecording({ prefersMidi = false } = {}): {
  isRecording: boolean;
  /** What is being recorded, or null. */
  recordingKind: RecordingKind | null;
  toggleRecording: () => Promise<void>;
  stopRecordingIfActive: () => Promise<boolean>;
  recordingNotice: RecordingNotice | null;
  canRecord: boolean;
} {
  const { project, store, dispatch, projectGeneration, isPreviewActive } =
    useProjectStore();
  const { play, stop: stopPlayback } = usePlayback();
  const [recordingKind, setRecordingKind] = useState<RecordingKind | null>(null);
  const isRecording = recordingKind !== null;
  const [recordingNotice, setRecordingNotice] = useState<RecordingNotice | null>(
    null,
  );

  const importGuardRef = useRef<ReturnType<typeof createImportGuard> | null>(null);
  const getImportGuard = useCallback(() => {
    if (importGuardRef.current === null) {
      importGuardRef.current = createImportGuard();
    }
    return importGuardRef.current;
  }, []);
  const startRef = useRef<SongPosition>({ beat: 0, heardAtMs: 0 });
  const recordingKindRef = useRef<RecordingKind>("audio");
  const targetTrackIdRef = useRef<string | undefined>(undefined);
  const targetSelectionRef = useRef(store.committed.selection);
  const audioRecorderRef = useRef<AudioRecorder | null>(null);
  const getAudioRecorder = useCallback(() => {
    if (audioRecorderRef.current === null) {
      audioRecorderRef.current = new AudioRecorder();
    }
    return audioRecorderRef.current;
  }, []);
  const midiRecorderRef = useRef<MidiInputRecorder | null>(null);
  const stagedAssetPathRef = useRef<string | null>(null);
  const importTokenRef = useRef<ReturnType<typeof beginImportBatch>["token"] | null>(
    null,
  );
  const recordingActiveRef = useRef(false);
  const stopInFlightRef = useRef(false);
  const startInFlightRef = useRef(false);

  useLayoutEffect(() => {
    const guard = getImportGuard();
    if (guard.projectGeneration !== projectGeneration) {
      importGuardRef.current = bumpProjectGeneration(guard, projectGeneration);
    }
  }, [getImportGuard, projectGeneration]);

  useEffect(() => {
    if (!recordingNotice) return;
    const timeout = window.setTimeout(() => setRecordingNotice(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [recordingNotice]);

  const finishRecording = useCallback(async () => {
    if (stopInFlightRef.current || !recordingActiveRef.current) return;
    stopInFlightRef.current = true;

    const { beat: startBeat, heardAtMs } = startRef.current;
    const kind = recordingKindRef.current;
    const token = importTokenRef.current;
    const preferTrackId = targetTrackIdRef.current;
    const selection = targetSelectionRef.current;
    let stagedAssetPath: string | null = null;

    try {
      if (performance.now() < heardAtMs) {
        // Stopped during the count-in, so there is nothing to keep.
        getAudioRecorder().cancel();
        midiRecorderRef.current?.cancel();
        return;
      }
      if (kind === "audio") {
        const wav = getAudioRecorder().stop(heardAtMs);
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

        if (isImportStale(getImportGuard(), token)) {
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

        if (isImportStale(getImportGuard(), token)) {
          await cleanupStagedAsset(imported.assetPath, token);
          return;
        }

        dispatch({ type: "COMMIT_PATCHES", patches: result.patches });
        dispatch({ type: "SET_SELECTION", selection: result.selection });
        stagedAssetPathRef.current = null;
      } else {
        const heardBeat =
          playbackEngine.getHeardPosition()?.beat ?? playbackEngine.getCurrentBeat();
        const notes = midiRecorderRef.current?.finish(heardBeat) ?? [];
        if (notes.length === 0) return;
        const result = buildRecordedMidiApply({
          committed: store.committed,
          notes,
          startBeat,
          selection,
          preferTrackId,
        });

        if (token && isImportStale(getImportGuard(), token)) {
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
      setRecordingKind(null);
      stopInFlightRef.current = false;
      if (playbackEngine.isPlaying()) {
        stopPlayback();
      }
    }
  }, [dispatch, getAudioRecorder, getImportGuard, stopPlayback, store.committed]);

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
    const targetTrackId =
      resolveRecordingTargetTrackId(project.tracks, project.selection.trackIds) ??
      (prefersMidi ? resolvePianoRollAuditionTrackId(project, null) : null);
    const kind = resolveRecordingTargetKind(
      project.tracks,
      targetTrackId ? [targetTrackId] : [],
    );
    recordingKindRef.current = kind;
    targetTrackIdRef.current = targetTrackId ?? undefined;
    targetSelectionRef.current = {
      ...project.selection,
      trackIds: targetTrackIdRef.current ? [targetTrackIdRef.current] : [],
    };

    const batch = beginImportBatch(getImportGuard());
    importGuardRef.current = batch.guard;
    importTokenRef.current = batch.token;

    midiRecorderRef.current = new MidiInputRecorder(
      (atMs) => playbackEngine.getHeardPosition(atMs)?.beat ?? null,
    );

    try {
      if (kind === "midi") {
        if (!(await midiKeyboards.connect())) throw new MidiKeyboardMissingError();
        midiRecorderRef.current.start(midiKeyboards);
      } else {
        await getAudioRecorder().start();
      }
      if (!playbackEngine.isPlaying()) {
        // One bar to get ready.
        await play(project.timeSignature.beatsPerBar);
      }
      const start = playbackEngine.getHeardPosition();
      if (!start) throw new Error("Playback stopped before recording began.");
      startRef.current = start;
    } catch (error) {
      getAudioRecorder().cancel();
      midiRecorderRef.current.cancel();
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
    setRecordingKind(kind);
    startInFlightRef.current = false;
  }, [
    getAudioRecorder,
    getImportGuard,
    isPreviewActive,
    play,
    prefersMidi,
    project,
  ]);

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
    recordingKind,
    toggleRecording,
    stopRecordingIfActive,
    recordingNotice,
    canRecord: !isBounceActive() && !isPreviewActive && !isRecording,
  };
}
