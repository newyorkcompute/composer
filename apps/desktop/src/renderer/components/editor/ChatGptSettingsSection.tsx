"use client";

import { Button } from "@composer/ui/components/button";
import { FINISH_SIGN_IN } from "@/hooks/useComposerSignIn";
import { useChatGptSignIn } from "@/hooks/useChatGptSignIn";
import type { ChatGptStatus } from "../../../shared/chatgpt";
import { SettingsError, SettingsRow } from "./SettingsParts";

function describe({ email, previousEmail }: ChatGptStatus, isWaiting: boolean): string {
  if (isWaiting) return FINISH_SIGN_IN;
  if (email) {
    return `Signed in as ${email}. Models under “Chat with your ChatGPT plan” use it. Dictation and music still need credits or a key.`;
  }
  const offer = "Use GPT in chat with your ChatGPT Plus or Pro plan, without an API key.";
  return previousEmail ? `${offer} You last signed in as ${previousEmail}.` : offer;
}

/** Signing in with ChatGPT, whose plan then pays for GPT in chat. */
export function ChatGptSettingsSection() {
  const { status, isWaiting, error, signIn, cancel, signOut } = useChatGptSignIn();

  if (!status?.isAvailable) return null;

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
        <Button variant="outline" size="sm" onClick={() => void signIn({ asSomeoneElse: true })}>
          Use another account
        </Button>
      )}
      <Button size="sm" onClick={() => void signIn()}>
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
