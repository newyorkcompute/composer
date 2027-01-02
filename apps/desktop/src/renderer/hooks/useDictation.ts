"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";

import { AudioRecorder } from "@/lib/audio/audio-recorder";
import { SPEECH_INPUT } from "@/lib/audio/microphone";
import { setDictationRelease } from "@/lib/audio/dictation-lock";
import { isRecordActive } from "@/lib/audio/record-lock";
import { toSpeechWav } from "@/lib/audio/speech-wav";
import { errorMessage } from "@/lib/ipc-error-message";
import { DICTATION_MAX_NAMES, DICTATION_MAX_SECONDS } from "@composer/assistant/dictation";

/** While "sending", the message goes out as soon as its words are in. */
export type DictationStatus = "idle" | "starting" | "listening" | "transcribing" | "sending";

const NOTHING_HEARD =
  "No speech was heard. Check which microphone is chosen in Settings, then try again.";

/** One press of the microphone button. It is over once it is no longer the current one. */
type Session = {
  recorder: AudioRecorder;
  startedAtMs: number;
  /** The song that was open when the user began to speak. The words are sent in no other. */
  songKey: string;
  /** Whether the words are sent once they are in, or wait in the box. */
  isSent: boolean;
};

type UnsentSpeech = Pick<Session, "songKey" | "isSent"> & { wav: Uint8Array };

export interface UseDictationOptions {
  /** Whether credits or a key pay for turning speech into text. */
  isAvailable: boolean;
  /** The microphone is let go once the message box is hidden. */
  isBoxShown: boolean;
  /** Names the user may say. */
  names: readonly string[];
  /** Changes when another song opens. */
  songKey: string;
  onText: (text: string, isSent: boolean) => void;
}

/** Turns speech into text for the chat box. Nothing is uploaded before the user is done speaking. */
export function useDictation({
  isAvailable,
  isBoxShown,
  names,
  songKey,
  onText,
}: UseDictationOptions) {
  const [status, setStatus] = useState<DictationStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  /** Speech that could not be sent, so that nobody has to say it again. */
  const [unsent, setUnsent] = useState<UnsentSpeech | null>(null);
  const sessionRef = useRef<Session | null>(null);
  // The chat and the song can change while the speech is turned into text.
  const latestRef = useRef({ songKey, onText });
  useLayoutEffect(() => {
    latestRef.current = { songKey, onText };
  });

  const clearError = () => {
    setError(null);
    setUnsent(null);
  };

  const end = (message: string | null = null) => {
    sessionRef.current?.recorder.cancel();
    sessionRef.current = null;
    setStatus("idle");
    setError(message);
  };

  const showWaiting = (session: Session) =>
    setStatus(session.isSent ? "sending" : "transcribing");

  const transcribe = async (session: Session, wav: Uint8Array) => {
    showWaiting(session);
    try {
      const text = await window.composer.dictation.transcribe({
        wav,
        names: names.slice(0, DICTATION_MAX_NAMES),
      });
      if (sessionRef.current !== session) return;
      end(text ? null : NOTHING_HEARD);
      const latest = latestRef.current;
      if (text) latest.onText(text, session.isSent && session.songKey === latest.songKey);
    } catch (failure) {
      if (sessionRef.current !== session) return;
      end(errorMessage(failure, "Could not turn your speech into text."));
      setUnsent({ wav, songKey: session.songKey, isSent: session.isSent });
    }
  };

  const finish = async () => {
    const session = sessionRef.current;
    if (!session?.recorder.isActive) return;
    showWaiting(session);
    try {
      const wav = await toSpeechWav(session.recorder.stop(session.startedAtMs));
      if (sessionRef.current !== session) return;
      if (wav) await transcribe(session, wav);
      else end(NOTHING_HEARD);
    } catch (failure) {
      if (sessionRef.current !== session) return;
      end(errorMessage(failure, "Could not read the recording."));
    }
  };

  /** Also works while the words are on their way to the box. */
  const send = () => {
    const session = sessionRef.current;
    if (!session) return;
    session.isSent = true;
    showWaiting(session);
    void finish();
  };

  const start = async () => {
    if (sessionRef.current) return;
    clearError();
    if (!isAvailable) {
      setError("Dictation needs an OpenAI or Gemini key, or your ChatGPT plan. Add one in Settings.");
      return;
    }
    if (isRecordActive()) {
      setError("Stop recording before you dictate.");
      return;
    }
    const session: Session = {
      recorder: new AudioRecorder({ input: SPEECH_INPUT }),
      startedAtMs: 0,
      songKey,
      isSent: false,
    };
    sessionRef.current = session;
    setStatus("starting");
    try {
      await session.recorder.start(() => void finish());
    } catch (failure) {
      if (sessionRef.current !== session) return;
      end(errorMessage(failure, "Could not use the microphone."));
      return;
    }
    if (sessionRef.current !== session) {
      // Ended while macOS was asking for permission.
      session.recorder.cancel();
      return;
    }
    session.startedAtMs = performance.now();
    setStatus("listening");
  };

  const retry = () => {
    if (!unsent || sessionRef.current) return;
    clearError();
    const { wav, ...kept } = unsent;
    const session: Session = { recorder: new AudioRecorder(), startedAtMs: 0, ...kept };
    sessionRef.current = session;
    void transcribe(session, wav);
  };

  /** Keeps what was said so far. */
  const release = useEffectEvent(() => (status === "starting" ? end() : void finish()));
  useEffect(() => {
    if (status !== "starting" && status !== "listening") return;
    if (status === "starting" && isBoxShown) return;
    const timer = setTimeout(release, isBoxShown ? DICTATION_MAX_SECONDS * 1000 : 0);
    return () => clearTimeout(timer);
  }, [status, isBoxShown]);

  useEffect(() => {
    if (status !== "starting" && status !== "listening") return;
    setDictationRelease(release);
    return () => setDictationRelease(null);
  }, [status]);

  useEffect(
    () => () => {
      sessionRef.current?.recorder.cancel();
      sessionRef.current = null;
    },
    [],
  );

  return {
    status,
    error,
    start: () => void start(),
    finish: () => void finish(),
    send,
    cancel: () => end(),
    clearError,
    retry: unsent ? retry : undefined,
  };
}

export type Dictation = ReturnType<typeof useDictation>;
