"use client";

import { useState, type ReactNode } from "react";

import { Button } from "@composer/ui/components/button";
import { GoogleButton } from "@composer/ui/components/google-button";
import { ComposerLogo } from "@composer/ui/composer-logo";
import googleLogo from "@composer/ui/google-logo.svg";
import { cn } from "@composer/ui/lib/utils";
import type { ComposerAccountStatus } from "../../../shared/composer-account";
import { setAiPayment } from "@/hooks/credits";
import { useChatGptSignIn } from "@/hooks/useChatGptSignIn";
import { FINISH_SIGN_IN, useComposerSignIn } from "@/hooks/useComposerSignIn";

const KEY_KINDS = "OpenAI, Claude or Gemini";

interface SetupText {
  title: string;
  description: string;
}

/** What someone is told while a ChatGPT plan is one of the choices. */
function textWithChatGpt({ isAvailable, email }: ComposerAccountStatus): SetupText {
  if (!isAvailable) {
    return {
      title: "Choose what answers the chat",
      description: `Use your ChatGPT Plus or Pro plan, or your own ${KEY_KINDS} key.`,
    };
  }
  if (email) {
    return {
      title: "Choose what pays for AI",
      description: `You’re signed in, but Composer is set to use your own keys, and there is no ${KEY_KINDS} key yet. A ChatGPT Plus or Pro plan can also pay for the chat.`,
    };
  }
  return {
    title: "Sign in to use AI",
    description:
      "Google signs you in to Composer, with credits for chat and music. ChatGPT uses your Plus or Pro plan, for chat only.",
  };
}

function textWithoutChatGpt({ isAvailable, email }: ComposerAccountStatus): SetupText {
  if (!isAvailable) {
    return {
      title: "Add an API key to use AI",
      description: `The chat works with your own ${KEY_KINDS} key.`,
    };
  }
  if (email) {
    return {
      title: "Choose what pays for AI",
      description: `You’re signed in, but Composer is set to use your own keys, and there is no ${KEY_KINDS} key yet.`,
    };
  }
  return {
    title: "Sign in to use AI",
    description: "Ask for parts, sounds and changes to your song. You can edit without an account.",
  };
}

function setupText(
  account: ComposerAccountStatus,
  isWaitingForGoogle: boolean,
  isWaitingForChatGpt: boolean,
  offersChatGpt: boolean,
): SetupText {
  if (isWaitingForChatGpt) return { title: "Sign in with ChatGPT", description: FINISH_SIGN_IN };
  const text = offersChatGpt ? textWithChatGpt(account) : textWithoutChatGpt(account);
  return isWaitingForGoogle ? { ...text, description: FINISH_SIGN_IN } : text;
}

function ChatError({ children }: { children: string | null }) {
  return (
    children && (
      <p className="max-w-72 text-xs text-pretty text-danger" role="alert">
        {children}
      </p>
    )
  );
}

function GoogleSignIn({ isWaiting, onSignIn }: { isWaiting: boolean; onSignIn: () => void }) {
  return isWaiting ? (
    <Button type="button" variant="outline" onClick={onSignIn}>
      Open the browser again
    </Button>
  ) : (
    <GoogleButton type="button" size="lg" logo={googleLogo} onClick={onSignIn} />
  );
}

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
  const chatGpt = useChatGptSignIn();
  const [creditsError, setCreditsError] = useState<string | null>(null);
  /** An older error of another button would hide why this one failed. */
  const [lastTried, setLastTried] = useState<"google" | "chatgpt" | "credits">("google");

  if (!status || !chatGpt.status) return <div className={isBelowLog ? undefined : "flex-1"} />;

  const payWithCredits = async () => {
    setLastTried("credits");
    setCreditsError(null);
    try {
      await setAiPayment("credits");
    } catch {
      setCreditsError("Composer couldn’t switch to your credits. Try again.");
    }
  };

  const offersChatGpt = chatGpt.status.isAvailable;
  const { title, description } = setupText(status, isWaiting, chatGpt.isWaiting, offersChatGpt);
  const errors = { google: signInError, chatgpt: chatGpt.error, credits: creditsError };
  const signInWithGoogle = () => {
    setLastTried("google");
    void signIn();
  };
  const signInWithChatGpt = () => {
    setLastTried("chatgpt");
    void chatGpt.signIn();
  };

  const composerButton = status.email ? (
    <Button type="button" onClick={() => void payWithCredits()}>
      Use Composer credits
    </Button>
  ) : (
    <GoogleSignIn isWaiting={isWaiting} onSignIn={signInWithGoogle} />
  );
  const actions = chatGpt.isWaiting ? (
    <Button type="button" variant="outline" onClick={() => void chatGpt.cancel()}>
      Cancel
    </Button>
  ) : (
    <>
      {status.isAvailable && composerButton}
      {offersChatGpt && !isWaiting && (
        <Button type="button" variant="outline" size="lg" onClick={signInWithChatGpt}>
          Continue with ChatGPT
        </Button>
      )}
      {onAddKey && (
        <Button type="button" variant="quiet" onClick={onAddKey}>
          {status.isAvailable ? "Use my own API key" : "Add an API key"}
        </Button>
      )}
    </>
  );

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
      <ChatError>{errors[lastTried]}</ChatError>
    </section>
  );
}
