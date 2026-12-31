"use client";

import { useEffect, useEffectEvent, useState } from "react";

import type { ComposerAccountStatus } from "../../shared/composer-account";

export const FINISH_SIGN_IN = "Finish signing in with your browser, then come back here.";

/** Who is signed in to Composer, and the way to sign in, which goes through the browser. */
export function useComposerSignIn() {
  /** Null until it has loaded. */
  const [status, setStatus] = useState<ComposerAccountStatus | null>(null);
  const [isWaiting, setIsWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const { account } = window.composer;
    void account.getStatus().then(setStatus);
    return account.onChange((next) => {
      setStatus(next);
      setIsWaiting(false);
      setError(null);
    });
  }, []);

  // Other places that offer the sign-in, such as Settings, have nothing to say about it.
  const showDeclined = useEffectEvent(() => {
    if (!isWaiting) return;
    setIsWaiting(false);
    setError("Sign-in was declined in your browser. You can try again whenever you like.");
  });
  useEffect(() => window.composer.account.onSignInDeclined(() => showDeclined()), []);

  const signIn = async () => {
    setError(null);
    try {
      await window.composer.account.signIn();
      setIsWaiting(true);
    } catch {
      setError("Composer couldn’t reach its server. Check your connection and try again.");
    }
  };

  return { status, isWaiting, error, signIn };
}
