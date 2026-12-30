"use client";

import { useState, type ReactNode } from "react";

import { Button } from "@composer/ui/components/button";
import { GoogleButton } from "@composer/ui/components/google-button";
import { ComposerLogo } from "@composer/ui/composer-logo";
import googleLogo from "@composer/ui/google-logo.svg";
import { cn } from "@composer/ui/lib/utils";
import { setAiPayment } from "@/hooks/credits";
import { useChatGptSignIn } from "@/hooks/useChatGptSignIn";
import { FINISH_SIGN_IN, useComposerSignIn } from "@/hooks/useComposerSignIn";

const KEY_KINDS = "OpenAI, Claude or Gemini";

/** Takes the place of the message box while nothing can answer, and leaves once something can. */
export function ChatSetup({
  isBelowLog,
  queue,
  onAddKey,
}: {
  /** Whether earlier messages are above it. Without any, it fills the chat. */
  isBelowLog: boolean;
  /** The messages that are sent once something can answer. */
  queue: ReactNode;
  onAddKey?: () => void;
}) {
  const { status, isWaiting, error: signInError, signIn } = useComposerSignIn();
  const [creditsError, setCreditsError] = useState<string | null>(null);
  const chatGpt = useChatGptSignIn();
  const error = signInError ?? creditsError ?? chatGpt.error;

  const payWithCredits = async () => {
    setCreditsError(null);
    try {
      await setAiPayment("credits");
    } catch {
      setCreditsError("Composer couldn’t switch to your credits. Try again.");
    }
  };

  const addKey = (label: string, variant: "default" | "quiet") =>
    onAddKey && (
      <Button type="button" variant={variant} onClick={onAddKey}>
        {label}
      </Button>
    );

  const planButton = (
    <Button type="button" variant="outline" size="lg" onClick={() => void chatGpt.signIn()}>
      Continue with ChatGPT
    </Button>
  );

  let title: string;
  let description: string;
  let actions: ReactNode;
  if (!status) {
    return <div className={isBelowLog ? undefined : "flex-1"} />;
  } else if (chatGpt.isWaiting) {
    title = "Sign in with ChatGPT";
    description = FINISH_SIGN_IN;
    actions = (
      <Button type="button" variant="outline" onClick={() => void chatGpt.cancel()}>
        Cancel
      </Button>
    );
  } else if (!status.isAvailable) {
    title = "Choose what answers the chat";
    description = `Use your ChatGPT Plus or Pro plan, or your own ${KEY_KINDS} key.`;
    actions = (
      <>
        {planButton}
        {addKey("Add an API key", "quiet")}
      </>
    );
  } else if (status.email) {
    title = "Choose what pays for AI";
    description = `You’re signed in, but Composer is set to use your own keys, and there is no ${KEY_KINDS} key yet. A ChatGPT Plus or Pro plan can also pay for the chat.`;
    actions = (
      <>
        <Button type="button" onClick={() => void payWithCredits()}>
          Use Composer credits
        </Button>
        {planButton}
        {addKey("Add my own API key", "quiet")}
      </>
    );
  } else {
    title = "Sign in to use AI";
    description = isWaiting
      ? FINISH_SIGN_IN
      : "Google signs you in to Composer, with credits for chat and music. ChatGPT uses your Plus or Pro plan, for chat only.";
    actions = (
      <>
        {isWaiting ? (
          <Button type="button" variant="outline" onClick={() => void signIn()}>
            Open the browser again
          </Button>
        ) : (
          <GoogleButton type="button" size="lg" logo={googleLogo} onClick={() => void signIn()} />
        )}
        {!isWaiting && planButton}
        {addKey("Use my own API key", "quiet")}
      </>
    );
  }

  return (
    <section
      aria-label={title}
      className={cn(
        "flex flex-col items-center justify-center gap-4 overflow-y-auto px-6 text-center",
        isBelowLog ? "shrink-0 border-t border-border py-5" : "min-h-0 flex-1 py-8",
      )}
    >
      <div className="w-full text-start empty:hidden">{queue}</div>
      {!isBelowLog && <ComposerLogo className="size-10 shrink-0" />}
      <div className="grid max-w-72 gap-1">
        <h3 className="text-sm font-medium">{title}</h3>
        <p className="text-sm text-pretty text-muted-foreground" role="status">
          {description}
        </p>
      </div>
      <div className="flex flex-col items-center gap-2">{actions}</div>
      {error && (
        <p className="max-w-72 text-xs text-pretty text-danger" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
