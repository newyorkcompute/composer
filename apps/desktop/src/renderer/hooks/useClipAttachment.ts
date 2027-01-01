"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { barBeats, type TimeSignature } from "@composer/song/time-signature";
import { useProjectStore } from "@/hooks/useProjectStore";
import { audioEngine } from "@/lib/audio/audio-engine";
import { findAttachedAudio } from "@/lib/agent/attached-audio";
import { AudioRecorder } from "@/lib/audio/audio-recorder";
import { startCountIn, type CountIn } from "@/lib/audio/count-in";
import { setDictationRelease } from "@/lib/audio/dictation-lock";
import { isRecordActive } from "@/lib/audio/record-lock";
import { addHum } from "@/lib/editor/add-hum";
import { applyImportedAudio } from "@/lib/editor/editor-file-import";
import { stageAudioFile } from "@/lib/editor/import-source";
import { errorMessage } from "@/lib/ipc-error-message";
import { cleanupStagedAsset } from "@/lib/music/cleanup-staged-asset";

/** Enough for a whole verse and chorus. */
export const HUM_MAX_SECONDS = 180;

/** What a recording is timed to. */
export interface HumBeat {
  /** When beat 1 is heard, on the `performance.now()` clock. */
  startMs: number;
  tempo: number;
  timeSignature: TimeSignature;
}

/** One recording or file. It is over once it is no longer the current one. */
interface Session {
  recorder: AudioRecorder;
  projectGeneration: number;
  startBeat: number;
  countIn: CountIn | null;
}

export type ClipAttachmentStatus = "idle" | "starting" | "counting" | "recording" | "saving";

export interface UseClipAttachmentOptions {
  /** The microphone is let go once the message box is hidden. */
  isBoxShown: boolean;
  /** The clip that the message in the box is about, and the track that was made for it, if any. */
  draftClipId: string | undefined;
  draftClipNewTrackId: string | undefined;
  setDraftClipId: (clipId: string | undefined, newTrackId?: string) => void;
  /** Whether something works on the song, which can't take audio until that is over. */
  isSongBusy: boolean;
  promptRef: RefObject<HTMLTextAreaElement | null>;
}

/**
 * Audio that goes with the message in the chat box: the user humming or singing, or a file. It goes
 * into the song at once, on a track of its own, so that it is never lost and Undo takes it out.
 */
export function useClipAttachment({
  isBoxShown,
  draftClipId,
  draftClipNewTrackId,
  setDraftClipId,
  isSongBusy,
  promptRef,
}: UseClipAttachmentOptions) {
  const { store, dispatch, projectGeneration } = useProjectStore();
  const songRef = useRef({ project: store.committed, projectGeneration });
  useLayoutEffect(() => {
    songRef.current = { project: store.committed, projectGeneration };
  });
  const [status, setStatus] = useState<ClipAttachmentStatus>("idle");
  const [beat, setBeat] = useState<HumBeat | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const isMicrophoneOpen = status === "starting" || status === "counting" || status === "recording";

  const end = (message: string | null = null) => {
    sessionRef.current?.recorder.cancel();
    sessionRef.current?.countIn?.cancel();
    sessionRef.current = null;
    setStatus("idle");
    setBeat(null);
    setError(message);
  };

  const begin = (firstStatus: ClipAttachmentStatus): Session => {
    const { project, projectGeneration: generation } = songRef.current;
    const beatsPerBar = barBeats(project.timeSignature);
    const session: Session = {
      recorder: new AudioRecorder(),
      projectGeneration: generation,
      startBeat: Math.floor(audioEngine.getCurrentBeat() / beatsPerBar) * beatsPerBar,
      countIn: null,
    };
    sessionRef.current = session;
    setError(null);
    setStatus(firstStatus);
    return session;
  };

  /** Runs a step of a session, and ends it if that fails. */
  const attempt = async (session: Session, step: () => Promise<void>, fallback: string) => {
    try {
      await step();
    } catch (failure) {
      if (sessionRef.current === session) end(errorMessage(failure, fallback));
    }
  };

  const attach = (clipId: string, trackId: string) => {
    end();
    setDraftClipId(clipId, trackId);
    promptRef.current?.focus();
  };

  const attached = draftClipId ? findAttachedAudio(store.committed, draftClipId) : null;
  /** Audio that was only added for this message also leaves the song. Undo brings it back. */
  const remove = () => {
    setDraftClipId(undefined);
    if (!draftClipNewTrackId || !attached) return;
    const { track, clip } = attached;
    if (track.id === draftClipNewTrackId && track.clips.length === 1) {
      dispatch({ type: "REMOVE_TRACKS", trackIds: [track.id] });
      return;
    }
    // It was moved to another track, or other clips were moved next to it.
    dispatch({ type: "COMMIT_PATCHES", patches: [{ type: "removeAudioClip", trackId: track.id, clipId: clip.id }] });
  };

  const finish = () => {
    const session = sessionRef.current;
    if (!session?.recorder.isActive || !session.countIn) return;
    const startMs = session.countIn.getEndMs();
    // There is nothing to keep from before the first beat.
    if (performance.now() < startMs) {
      end();
      return;
    }
    setStatus("saving");
    void attempt(
      session,
      async () => {
        const clip = await addHum(session.recorder.stop(startMs), {
          startBeat: session.startBeat,
          projectGeneration: session.projectGeneration,
          getProject: () => songRef.current.project,
          isCancelled: () => sessionRef.current !== session,
          dispatch,
        });
        attach(clip.id, clip.trackId);
      },
      "Could not save the recording.",
    );
  };

  const record = () => {
    if (sessionRef.current) return;
    if (isRecordActive()) {
      setError("Stop recording before you hum in the chat.");
      return;
    }
    audioEngine.stop();
    const session = begin("starting");
    const isOver = () => sessionRef.current !== session;
    const start = async () => {
      await session.recorder.start(() => {
        if (isOver()) return;
        if (session.countIn) finish();
        else end("The microphone was disconnected.");
      });
      // Ended while macOS was asking for permission.
      if (isOver()) return session.recorder.cancel();
      const { tempo, timeSignature } = songRef.current.project;
      const countIn = await startCountIn({ tempo, timeSignature });
      if (isOver()) return countIn.cancel();
      session.countIn = countIn;
      setBeat({ startMs: countIn.getEndMs(), tempo, timeSignature });
      setStatus("counting");
    };
    void attempt(session, start, "Could not use the microphone.");
  };

  const attachFile = (file: File) => {
    if (sessionRef.current) {
      if (isMicrophoneOpen) setError("Finish recording first, then add the file.");
      return;
    }
    if (isSongBusy) {
      setError("Composer is still working on the song. Add the file when it’s done.");
      return;
    }
    const session = begin("saving");
    const importFile = async () => {
      const context = { projectGeneration: session.projectGeneration };
      const imported = await stageAudioFile(file, context, window.composer.files.importAudioData);
      const { clipId, trackId } = await applyImportedAudio(
        imported,
        { startBeat: session.startBeat, forceNewTrack: true },
        { ...context, importGeneration: 0 },
        {
          // A cancelled import is refused like one for another song.
          getGuard: () => ({
            projectGeneration: songRef.current.projectGeneration,
            importGeneration: sessionRef.current === session ? 0 : 1,
          }),
          getProject: () => songRef.current.project,
          dispatch,
          cleanupStagedAsset,
          importContext: () => context,
        },
      );
      attach(clipId, trackId);
    };
    void attempt(session, importFile, `“${file.name}” could not be added.`);
  };

  const startMs = beat?.startMs;
  useEffect(() => {
    if (status !== "counting" || startMs === undefined) return;
    const timer = setTimeout(() => setStatus("recording"), Math.max(0, startMs - performance.now()));
    return () => clearTimeout(timer);
  }, [status, startMs]);

  /** Keeps what was sung so far. */
  const release = useEffectEvent(() => (status === "recording" ? finish() : end()));
  useEffect(() => {
    if (!isMicrophoneOpen || (isBoxShown && status !== "recording")) return;
    const timer = setTimeout(release, isBoxShown ? HUM_MAX_SECONDS * 1000 : 0);
    return () => clearTimeout(timer);
  }, [isMicrophoneOpen, isBoxShown, status]);

  useEffect(() => {
    if (!isMicrophoneOpen) return;
    setDictationRelease(release);
    return () => setDictationRelease(null);
  }, [isMicrophoneOpen]);

  // It belongs to the song that was open. This also runs when the chat goes away.
  const drop = useEffectEvent(() => sessionRef.current && end());
  useEffect(() => () => void drop(), [projectGeneration]);

  return {
    status,
    beat,
    error,
    /** The audio that goes with the message. */
    clipId: attached?.clip.id,
    remove,
    record,
    attachFile,
    finish,
    cancel: () => end(),
    clearError: () => setError(null),
  };
}

export type ClipAttachment = ReturnType<typeof useClipAttachment>;
