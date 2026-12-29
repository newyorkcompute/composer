"use client";

import { useEffect, useState } from "react";

import { Button } from "@composer/ui/components/button";
import { errorMessage } from "@/lib/ipc-error-message";
import type { ChatGptStatus } from "../../../shared/chatgpt";
import { SettingsError, SettingsRow } from "./SettingsParts";

function describe({ email, previousEmail }: ChatGptStatus, isWaiting: boolean): string {
  if (isWaiting) return "Finish signing in with your browser, then come back here.";
  if (email) {
    return `Signed in as ${email}. Models under “Chat with your ChatGPT plan” use it. Dictation still needs an API key.`;
  }
  const offer = "Use GPT in chat with your ChatGPT Plus or Pro plan, without an API key.";
  return previousEmail ? `${offer} You last signed in as ${previousEmail}.` : offer;
}

/** Signing in with ChatGPT, whose plan then pays for GPT in chat. */
export function ChatGptSettingsSection() {
  const [status, setStatus] = useState<ChatGptStatus | null>(null);
  const [isWaiting, setIsWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const { chatGpt } = window.composer;
    void chatGpt.getStatus().then(setStatus);
    return chatGpt.onChange(setStatus);
  }, []);

  if (!status) return null;

  const signIn = async (asSomeoneElse: boolean) => {
    setIsWaiting(true);
    setError(null);
    try {
      setStatus(await window.composer.chatGpt.signIn({ asSomeoneElse }));
    } catch (cause) {
      setError(errorMessage(cause, "Could not sign in with ChatGPT."));
    } finally {
      setIsWaiting(false);
    }
  };

  const cancel = async () => {
    await window.composer.chatGpt.cancelSignIn();
  };

  const signOut = async () => {
    setError(null);
    try {
      await window.composer.chatGpt.signOut();
    } catch (cause) {
      setError(errorMessage(cause, "Could not sign out of ChatGPT."));
    }
  };

  const signedInControls = (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => void window.composer.chatGpt.openUsage()}
      >
        Manage usage
      </Button>
      <Button variant="outline" size="sm" onClick={() => void signOut()}>
        Sign out
      </Button>
    </>
  );
  const signedOutControls = (
    <>
      {status.previousEmail && (
        <Button variant="outline" size="sm" onClick={() => void signIn(true)}>
          Use another account
        </Button>
      )}
      <Button size="sm" onClick={() => void signIn(false)}>
        Continue with ChatGPT
      </Button>
    </>
  );
  const waitingControls = (
    <Button variant="outline" size="sm" onClick={() => void cancel()}>
      Cancel
    </Button>
  );

  return (
    <SettingsRow
      titleId="chatgpt-settings-title"
      title="Your ChatGPT plan"
      description={describe(status, isWaiting)}
      control={isWaiting ? waitingControls : status.email ? signedInControls : signedOutControls}
    >
      {error && <SettingsError>{error}</SettingsError>}
    </SettingsRow>
  );
}
