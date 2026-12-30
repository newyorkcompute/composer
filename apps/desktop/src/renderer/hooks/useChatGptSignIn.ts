"use client";

import { useEffect, useState } from "react";

import type { ChatGptStatus } from "../../shared/chatgpt";
import { errorMessage } from "@/lib/ipc-error-message";

/** Who is signed in with ChatGPT, and the way to sign in, which goes through the browser. */
export function useChatGptSignIn() {
  /** Null until it has loaded. */
  const [status, setStatus] = useState<ChatGptStatus | null>(null);
  const [isWaiting, setIsWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const { chatGpt } = window.composer;
    void chatGpt.getStatus().then(setStatus);
    return chatGpt.onChange(setStatus);
  }, []);

  const signIn = async (options: { asSomeoneElse: boolean } = { asSomeoneElse: false }) => {
    setIsWaiting(true);
    setError(null);
    try {
      setStatus(await window.composer.chatGpt.signIn(options));
    } catch (cause) {
      setError(errorMessage(cause, "Could not sign in with ChatGPT."));
    } finally {
      setIsWaiting(false);
    }
  };

  const cancel = () => window.composer.chatGpt.cancelSignIn();

  const signOut = async () => {
    setError(null);
    try {
      await window.composer.chatGpt.signOut();
    } catch (cause) {
      setError(errorMessage(cause, "Could not sign out of ChatGPT."));
    }
  };

  return { status, isWaiting, error, signIn, cancel, signOut };
}
