"use client";

import { useState, type ReactNode } from "react";

import { Button } from "@composer/ui/components/button";
import { ChatGptButton } from "@composer/ui/components/chatgpt-button";
import { GoogleButton } from "@composer/ui/components/google-button";
import { ComposerLogo } from "@composer/ui/composer-logo";
import googleLogo from "@composer/ui/google-logo.svg";
import { cn } from "@composer/ui/lib/utils";
import { setAiPayment } from "@/hooks/credits";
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
  const { status, offersChatGpt, isWaiting, error: signInError, signIn } = useComposerSignIn();
  const [creditsError, setCreditsError] = useState<string | null>(null);
  const error = signInError ?? creditsError;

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

  let title: string;
  let description: string;
  let actions: ReactNode;
  if (!status) {
    return <div className={isBelowLog ? undefined : "flex-1"} />;
  } else if (!status.isAvailable) {
    title = "Add an API key to use AI";
    description = `The chat works with your own ${KEY_KINDS} key.`;
    actions = addKey("Add an API key", "default");
  } else if (status.email) {
    title = "Choose what pays for AI";
    description = `You’re signed in, but Composer is set to use your own keys, and there is no ${KEY_KINDS} key yet.`;
    actions = (
      <>
        <Button type="button" onClick={() => void payWithCredits()}>
          Use Composer credits
        </Button>
        {addKey("Add my own API key", "quiet")}
      </>
    );
  } else {
    title = "Sign in to use AI";
    description = isWaiting
      ? FINISH_SIGN_IN
      : "Ask for parts, sounds and changes to your song. You can edit without an account.";
    actions = (
      <>
        {isWaiting ? (
          <Button type="button" variant="outline" onClick={() => void signIn()}>
            Open the browser again
          </Button>
        ) : (
          <>
            <GoogleButton type="button" size="lg" logo={googleLogo} onClick={() => void signIn()} />
            {offersChatGpt && <ChatGptButton type="button" size="lg" onClick={() => void signIn()} />}
          </>
        )}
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
