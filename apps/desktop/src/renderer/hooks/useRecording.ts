"use client";

import { beatsToDurationSeconds } from "@composer/song/audio-clip-alignment";
import { projectEndBeat } from "@composer/song/clip-edit";
import { applyPatches, type ProjectPatch } from "@composer/song";
import { barBeats } from "@composer/song/time-signature";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNoticeToast, type Notice } from "@/hooks/useNoticeToast";
import { AudioRecorder } from "@/lib/audio/audio-recorder";
import {
  AudioRecorderDeviceMissingError,
  AudioRecorderPermissionDeniedError,
} from "@/lib/audio/microphone";
import { isBounceActive } from "@/lib/audio/bounce-lock";
import { endDictation } from "@/lib/audio/dictation-lock";
import { requestRecordStop, setRecordActive, setRecordStopHandler } from "@/lib/audio/record-lock";
import type { CycleBeatRange } from "@/lib/audio/playback-cycle";
import { audioEngine, type SongPosition } from "@/lib/audio/audio-engine";
import {
  cameRound,
  mergePasses,
  notesByPass,
  recordingPasses,
  type RecordingPass,
} from "@/lib/audio/recording-passes";
import { loadAudioDurationBeats } from "@/lib/editor/drop-import-audio";
import { cleanupStagedAsset } from "@/lib/music/cleanup-staged-asset";
import {
  beginImportBatch,
  bumpProjectGeneration,
  createImportGuard,
  isImportStale,
} from "@/lib/editor/import-guard";
import {
  buildRecordedAudioApply,
  buildRecordedMidiApply,
  makeRoomPatches,
  recordingFileName,
  resolveRecordingTargetKind,
  resolveRecordingTargetTrackId,
  type RecordingKind,
} from "@/lib/editor/record-apply";
import {
  buildRecordedAudioTakes,
  buildRecordedMidiTakes,
  findClipToRetake,
  takeRoom,
  type RecordedTakesApply,
} from "@/lib/editor/record-takes";
import { resolvePianoRollAuditionTrackId } from "@/lib/editor/piano-roll-audition";
import { MidiInputRecorder } from "@/lib/midi/midi-input-recorder";
import { midiKeyboards, MidiKeyboardMissingError } from "@/lib/midi/midi-keyboards";
import { countFeature } from "@/lib/count-feature";
import { usePlayback } from "./usePlayback";
import { useProjectStore } from "./useProjectStore";
import type { StepRecording } from "./useStepRecording";

const LAST_MOMENT_MS = 500;

const NO_STEPS: StepRecording = {
  begin: () => false,
  covers: () => false,
  end: () => 0,
  cancel: () => undefined,
};

/**
 * Playback stops a little before its last moment is heard, so this waits a bit longer. What is
 * recorded past the end of the song is cut off anyway. Returns how to stop waiting.
 */
function afterPlaybackStops(callback: () => void): () => void {
  let timeout: number | undefined;
  const unsubscribe = audioEngine.subscribe(({ state }) => {
    if (state === "stopped") timeout ??= window.setTimeout(callback, LAST_MOMENT_MS);
  });
  return () => {
    unsubscribe();
    window.clearTimeout(timeout);
  };
}

const MICROPHONE_LOST_NOTICE: Notice = {
  kind: "error",
  message: "The microphone was disconnected, so recording stopped.",
};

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

type ImportToken = ReturnType<typeof beginImportBatch>["token"];

async function cleanupStagedAssets(assetPaths: readonly string[], token: ImportToken) {
  await Promise.all(assetPaths.map((assetPath) => cleanupStagedAsset(assetPath, token.projectGeneration)));
}

function isSameCycle(cycle: CycleBeatRange, other: CycleBeatRange | null): boolean {
  return cycle.startBeat === other?.startBeat && cycle.endBeat === other.endBeat;
}

/** Where the last clip that a recording added or replaced ends. */
function recordedEndBeat(patches: readonly ProjectPatch[]): number {
  const ends = patches.map((patch) =>
    "clip" in patch ? patch.clip.startBeat + patch.clip.durationBeats : 0,
  );
  return Math.max(0, ...ends);
}

type FinishedRecording = RecordedTakesApply & { takeCount: number };

/** The take to play first: the last one that was not cut short. */
function takeToPlay(passes: readonly RecordingPass[]): number {
  const lastWhole = passes.findLastIndex(({ isWhole }) => isWhole);
  return lastWhole >= 0 ? lastWhole : passes.length - 1;
}

function takesNotice(count: number): Notice | null {
  if (count < 2) return null;
  return {
    kind: "success",
    message: `Recorded ${count} takes. Switch between them beside the clip.`,
  };
}

/**
 * `prefersMidi` records the MIDI track the on-screen keyboard plays when no track is selected.
 * `stepRecording` takes the drums that go on the steps of the open step sequencer.
 */
export function useRecording({
  prefersMidi = false,
  stepRecording = NO_STEPS,
}: { prefersMidi?: boolean; stepRecording?: StepRecording } = {}): {
  isRecording: boolean;
  /** What is being recorded, or null. */
  recordingKind: RecordingKind | null;
  toggleRecording: () => Promise<void>;
  stopRecordingIfActive: () => Promise<boolean>;
  canRecord: boolean;
} {
  const { project, store, dispatch, projectGeneration, isPreviewActive } =
    useProjectStore();
  const { play, stop: stopPlayback } = usePlayback();
  const [recordingKind, setRecordingKind] = useState<RecordingKind | null>(null);
  const isRecording = recordingKind !== null;
  const [recordingNotice, setRecordingNotice] = useState<Notice | null>(null);
  useNoticeToast("recording", recordingNotice, setRecordingNotice);

  const importGuardRef = useRef<ReturnType<typeof createImportGuard> | null>(null);
  const getImportGuard = useCallback(() => {
    if (importGuardRef.current === null) {
      importGuardRef.current = createImportGuard();
    }
    return importGuardRef.current;
  }, []);
  const startRef = useRef<SongPosition>({ beat: 0, unwrappedBeat: 0, heardAtMs: 0 });
  const songEndBeatRef = useRef(0);
  const committedRef = useRef(store.committed);
  useLayoutEffect(() => {
    committedRef.current = store.committed;
  }, [store.committed]);
  const cycleRef = useRef<CycleBeatRange | null>(null);
  const retakenClipIdRef = useRef<string | null>(null);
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
  const importTokenRef = useRef<ImportToken | null>(null);
  const recordingActiveRef = useRef(false);
  const stopInFlightRef = useRef(false);
  const startInFlightRef = useRef(false);
  const microphoneLostRef = useRef(false);

  useLayoutEffect(() => {
    const guard = getImportGuard();
    if (guard.projectGeneration !== projectGeneration) {
      importGuardRef.current = bumpProjectGeneration(guard, projectGeneration);
    }
  }, [getImportGuard, projectGeneration]);

  const finishRecording = useCallback(async () => {
    if (stopInFlightRef.current || !recordingActiveRef.current) return;
    stopInFlightRef.current = true;

    const start = startRef.current;
    // Stopped during the count-in, so there is nothing to keep.
    const isCountIn = performance.now() < start.heardAtMs;
    const end = audioEngine.getHeardPosition();
    // At once, as saving many takes can take a moment.
    if (audioEngine.isPlaying()) stopPlayback();
    const activeCycle = audioEngine.getActiveCycle();
    if (isCountIn) stepRecording.cancel();
    const stepHitCount = stepRecording.end();
    const cycle = cycleRef.current;
    const retakenClipId = retakenClipIdRef.current;
    const kind = recordingKindRef.current;
    const token = importTokenRef.current;
    // A new time signature or length can end the song before the take. It keeps the room it had.
    const room = makeRoomPatches(store.committed, songEndBeatRef.current);
    const committed = applyPatches(store.committed, room);
    const target = {
      committed,
      selection: targetSelectionRef.current,
      preferTrackId: targetTrackIdRef.current,
    };
    const stagedAssetPaths: string[] = [];

    /** One for each time round the cycle, or null for a recording that is one piece. */
    const findPasses = () => {
      if (!cycle || !end || !isSameCycle(cycle, activeCycle)) return null;
      const { tempo, timeSignature } = committed;
      const span = { start, end, cycle, tempo, beatsPerBar: barBeats(timeSignature) };
      if (!cameRound(span) && !retakenClipId) return null;
      const passes = recordingPasses(span)?.slice(-takeRoom(committed, retakenClipId));
      return passes ? { cycle, passes } : null;
    };

    const finishAudio = async (): Promise<FinishedRecording | null> => {
      const looped = findPasses();
      const recorder = getAudioRecorder();
      const wavs = looped
        ? recorder.stopInStretches(looped.passes)
        : [recorder.stop(start.heardAtMs)];
      if (typeof window.composer.files.importAudioData !== "function") {
        throw new Error(
          "Recording needs an app restart (preload out of date). Quit and relaunch Composer.",
        );
      }
      if (!token) {
        throw new Error("Recording session is no longer valid.");
      }

      const { projectGeneration: generation } = token;
      const fileName = recordingFileName("Recording", committed);
      const results = await Promise.allSettled(
        wavs.map((wav) =>
          window.composer.files.importAudioData(fileName, wav, {
            projectGeneration: generation,
          }),
        ),
      );
      const files = results.flatMap((result) =>
        result.status === "fulfilled" ? [result.value] : [],
      );
      stagedAssetPaths.push(...files.map(({ assetPath }) => assetPath));
      const failure = results.find((result) => result.status === "rejected");
      if (failure) throw failure.reason;
      if (isImportStale(getImportGuard(), token)) return null;
      const measured = await Promise.all(
        files.map(async (file) => {
          const beats = await loadAudioDurationBeats(file.url, committed.tempo);
          return { ...file, sourceSeconds: beatsToDurationSeconds(beats, committed.tempo) };
        }),
      );
      if (looped) {
        const playIndex = takeToPlay(looped.passes);
        return {
          ...buildRecordedAudioTakes({
            ...target,
            cycle: looped.cycle,
            retakenClipId,
            imported: measured,
            playIndex,
          }),
          takeCount: files.length,
        };
      }
      const imported = measured[0]!;
      return {
        ...buildRecordedAudioApply({
          ...target,
          imported,
          startBeat: start.beat,
          durationBeats: (imported.sourceSeconds * committed.tempo) / 60,
        }),
        takeCount: 1,
      };
    };

    const finishMidi = (): FinishedRecording | null => {
      const endBeat = end?.unwrappedBeat ?? audioEngine.getCurrentBeat();
      const notes = midiRecorderRef.current?.finish(endBeat) ?? [];
      if (notes.length === 0) return null;
      const looped = findPasses();
      if (!looped) {
        return {
          ...buildRecordedMidiApply({
            ...target,
            notes: mergePasses(notes, cycle ?? activeCycle),
            startBeat: start.beat,
          }),
          takeCount: 1,
        };
      }
      const notesOfPasses = notesByPass(notes, looped.passes, looped.cycle);
      const isPlayed = (_: unknown, index: number) => notesOfPasses[index]!.length > 0;
      const takes = notesOfPasses.filter(isPlayed);
      if (takes.length === 0) return null;
      return {
        ...buildRecordedMidiTakes({
          ...target,
          cycle: looped.cycle,
          retakenClipId,
          takes,
          playIndex: takeToPlay(looped.passes.filter(isPlayed)),
        }),
        takeCount: takes.length,
      };
    };

    try {
      if (isCountIn) {
        getAudioRecorder().cancel();
        midiRecorderRef.current?.cancel();
        if (microphoneLostRef.current) setRecordingNotice(MICROPHONE_LOST_NOTICE);
        return;
      }
      const finished = kind === "audio" ? await finishAudio() : finishMidi();
      if (token && isImportStale(getImportGuard(), token)) {
        await cleanupStagedAssets(stagedAssetPaths, token);
        return;
      }
      if (!finished) {
        if (stepHitCount > 0) countFeature("midi recording");
        return;
      }
      // The song can have changed while the take was saved.
      const extend = makeRoomPatches(committedRef.current, recordedEndBeat(finished.patches));
      dispatch({ type: "COMMIT_PATCHES", patches: [...extend, ...finished.patches] });
      dispatch({ type: "SET_SELECTION", selection: finished.selection });
      countFeature(kind === "audio" ? "audio recording" : "midi recording");
      setRecordingNotice(
        microphoneLostRef.current ? MICROPHONE_LOST_NOTICE : takesNotice(finished.takeCount),
      );
    } catch (error) {
      if (token) await cleanupStagedAssets(stagedAssetPaths, token);
      setRecordingNotice({
        kind: "error",
        message: recordingErrorMessage(error, kind),
      });
    } finally {
      importTokenRef.current = null;
      recordingActiveRef.current = false;
      setRecordActive(false);
      setRecordingKind(null);
      stopInFlightRef.current = false;
      audioEngine.silenceClip(null);
    }
  }, [dispatch, getAudioRecorder, getImportGuard, stepRecording, stopPlayback, store]);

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
    endDictation();
    microphoneLostRef.current = false;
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
      (atMs, type) => {
        const position = audioEngine.getHeardPosition(atMs);
        // A note that began before the steps can still end there.
        const isOnStep = type === "down" && position && stepRecording.covers(position.beat);
        return position && !isOnStep ? position.unwrappedBeat : null;
      },
    );

    try {
      if (kind === "midi") {
        if (!(await midiKeyboards.connect())) throw new MidiKeyboardMissingError();
        midiRecorderRef.current.start(midiKeyboards);
      } else {
        await getAudioRecorder().start(() => {
          microphoneLostRef.current = true;
          requestRecordStop();
        });
      }
      const recordsSteps = kind === "midi" && stepRecording.begin(targetTrackIdRef.current);
      // Its old take would play over the new ones.
      const retaken = recordsSteps
        ? null
        : findClipToRetake(project, targetTrackIdRef.current, audioEngine.getActiveCycle());
      retakenClipIdRef.current = retaken?.id ?? null;
      audioEngine.silenceClip(retakenClipIdRef.current);
      if (!audioEngine.isPlaying()) {
        // One bar to get ready.
        await play(barBeats(project.timeSignature));
      }
      const start = audioEngine.getHeardPosition();
      if (!start) throw new Error("Playback stopped before recording began.");
      if (microphoneLostRef.current) {
        throw new AudioRecorderDeviceMissingError(MICROPHONE_LOST_NOTICE.message);
      }
      startRef.current = start;
      songEndBeatRef.current = projectEndBeat(project.lengthBars, barBeats(project.timeSignature));
      cycleRef.current = audioEngine.getActiveCycle();
    } catch (error) {
      getAudioRecorder().cancel();
      midiRecorderRef.current.cancel();
      stepRecording.cancel();
      audioEngine.silenceClip(null);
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
    stepRecording,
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

  // Playback also stops by itself, at the end of the song.
  useEffect(() => {
    if (!isRecording) return;
    return afterPlaybackStops(() => void finishRecording());
  }, [finishRecording, isRecording]);

  return {
    isRecording,
    recordingKind,
    toggleRecording,
    stopRecordingIfActive,
    canRecord: !isBounceActive() && !isPreviewActive && !isRecording,
  };
}
