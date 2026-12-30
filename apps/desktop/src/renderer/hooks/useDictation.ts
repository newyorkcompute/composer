"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";

import { AudioRecorder } from "@/lib/audio/audio-recorder";
import { SPEECH_INPUT } from "@/lib/audio/microphone";
import { setDictationRelease } from "@/lib/audio/dictation-lock";
import { isRecordActive } from "@/lib/audio/record-lock";
import { toSpeechWav } from "@/lib/audio/speech-wav";
import { errorMessage } from "@/lib/ipc-error-message";
import { DICTATION_MAX_NAMES, DICTATION_MAX_SECONDS } from "@composer/assistant/dictation";

export type DictationStatus = "idle" | "starting" | "listening" | "transcribing";

const NOTHING_HEARD =
  "No speech was heard. Check which microphone is chosen in Settings, then try again.";

/** One press of the microphone button. It is over once it is no longer the current one. */
type Session = { recorder: AudioRecorder; startedAtMs: number };

export interface UseDictationOptions {
  /** Whether credits or a key pay for turning speech into text. */
  isAvailable: boolean;
  /** The microphone is let go once the message box is hidden. */
  isBoxShown: boolean;
  /** Names the user may say. */
  names: readonly string[];
  onText: (text: string) => void;
}

/** Turns speech into text for the chat box. Nothing is sent before the user is done speaking. */
export function useDictation({ isAvailable, isBoxShown, names, onText }: UseDictationOptions) {
  const [status, setStatus] = useState<DictationStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  /** Speech that could not be sent, so that nobody has to say it again. */
  const [unsentWav, setUnsentWav] = useState<Uint8Array | null>(null);
  const sessionRef = useRef<Session | null>(null);

  const clearError = () => {
    setError(null);
    setUnsentWav(null);
  };

  const end = (message: string | null = null) => {
    sessionRef.current?.recorder.cancel();
    sessionRef.current = null;
    setStatus("idle");
    setError(message);
  };

  const transcribe = async (session: Session, wav: Uint8Array) => {
    setStatus("transcribing");
    try {
      const text = await window.composer.dictation.transcribe({
        wav,
        names: names.slice(0, DICTATION_MAX_NAMES),
      });
      if (sessionRef.current !== session) return;
      end(text ? null : NOTHING_HEARD);
      if (text) onText(text);
    } catch (failure) {
      if (sessionRef.current !== session) return;
      end(errorMessage(failure, "Could not turn your speech into text."));
      setUnsentWav(wav);
    }
  };

  const finish = async () => {
    const session = sessionRef.current;
    if (!session?.recorder.isActive) return;
    setStatus("transcribing");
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

  const start = async () => {
    if (sessionRef.current) return;
    clearError();
    if (!isAvailable) {
      setError("Dictation needs an OpenAI or Gemini key. Add one in Settings.");
      return;
    }
    if (isRecordActive()) {
      setError("Stop recording before you dictate.");
      return;
    }
    const session = { recorder: new AudioRecorder({ input: SPEECH_INPUT }), startedAtMs: 0 };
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
    if (!unsentWav || sessionRef.current) return;
    clearError();
    const session = { recorder: new AudioRecorder(), startedAtMs: 0 };
    sessionRef.current = session;
    void transcribe(session, unsentWav);
  };

  const finishNow = useEffectEvent(() => void finish());
  useEffect(() => {
    if (status !== "listening") return;
    if (!isBoxShown) {
      finishNow();
      return;
    }
    const timer = setTimeout(finishNow, DICTATION_MAX_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [status, isBoxShown]);

  /** Keeps what was said so far. */
  const release = useEffectEvent(() => (status === "starting" ? end() : void finish()));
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
    cancel: () => end(),
    clearError,
    retry: unsentWav ? retry : undefined,
  };
}

export type Dictation = ReturnType<typeof useDictation>;
