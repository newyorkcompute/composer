"use client";

import { useEffect, useEffectEvent, useId, useState } from "react";

import { Button } from "@composer/ui/components/button";
import { ChatGptButton } from "@composer/ui/components/chatgpt-button";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@composer/ui/components/dialog";
import { GoogleButton } from "@composer/ui/components/google-button";
import { ComposerLogo } from "@composer/ui/composer-logo";
import googleLogo from "@composer/ui/google-logo.svg";
import { FINISH_SIGN_IN, useComposerSignIn } from "@/hooks/useComposerSignIn";
import { WelcomeFilm } from "./WelcomeFilm";

/** Shows how Composer works on the first launch, and again from the Help menu. */
export function Welcome({
  isSongEmpty,
  onFirstClose,
}: {
  isSongEmpty: boolean;
  /** The first launch goes on from here. Closing it after the Help menu doesn't call this. */
  onFirstClose: () => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [isFirst, setIsFirst] = useState(false);
  const { status, offersChatGpt, isWaiting, error, signIn } = useComposerSignIn();
  const actionsId = useId();

  const showIfDue = useEffectEvent((isDue: boolean) => {
    // A song that Composer was opened with is what the person came for.
    if (!isDue || !isSongEmpty) return;
    setIsFirst(true);
    setIsOpen(true);
  });
  useEffect(() => {
    void window.composer.settings.isWelcomeDue().then((isDue) => showIfDue(isDue));
  }, []);

  useEffect(
    () =>
      window.composer.app.onMenuCommand((command) => {
        if (command === "welcome") setIsOpen(true);
      }),
    [],
  );

  const changeOpen = (open: boolean) => {
    setIsOpen(open);
    if (open) return;
    void window.composer.settings.finishWelcome();
    if (isFirst) onFirstClose();
    setIsFirst(false);
  };

  const closeOnceSignedIn = useEffectEvent((email: string | null) => {
    if (isOpen && email) changeOpen(false);
  });
  useEffect(() => window.composer.account.onChange(({ email }) => closeOnceSignedIn(email)), []);

  if (!status) return null;
  const canSignIn = status.isAvailable && !status.email;

  return (
    <Dialog open={isOpen} onOpenChange={changeOpen}>
      <DialogBackdrop />
      <DialogContent
        className="w-[min(780px,calc(100vw-2rem))]"
        // The film's steps come first in the page.
        initialFocus={() => document.getElementById(actionsId)?.querySelector("button") ?? null}
      >
        <WelcomeFilm />
        <div className="sticky bottom-0 flex items-center justify-between gap-8 border-t border-(--color-border) bg-(--surface-floating) p-5">
          <div className="flex items-center gap-3.5">
            <ComposerLogo className="size-11 shrink-0" />
            <div>
              <DialogTitle size="lg">Welcome to Composer</DialogTitle>
              <DialogDescription size="lg" role="status">
                {isWaiting ? FINISH_SIGN_IN : "Make songs with AI. Edit every part."}
              </DialogDescription>
              {error && (
                <p className="text-sm text-danger" role="alert">
                  {error}
                </p>
              )}
            </div>
          </div>
          <div id={actionsId} className="flex w-60 shrink-0 flex-col gap-1">
            {canSignIn && !isWaiting && (
              <GoogleButton
                type="button"
                size="lg"
                logo={googleLogo}
                onClick={() => void signIn()}
              />
            )}
            {canSignIn && !isWaiting && offersChatGpt && (
              <ChatGptButton type="button" size="lg" onClick={() => void signIn()} />
            )}
            {canSignIn && isWaiting && (
              <Button type="button" variant="outline" size="lg" onClick={() => void signIn()}>
                Open the browser again
              </Button>
            )}
            <DialogClose variant={canSignIn ? "quiet" : "default"} size="lg">
              {canSignIn ? "Look around first" : "Get started"}
            </DialogClose>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
