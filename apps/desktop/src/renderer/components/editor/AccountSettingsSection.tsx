"use client";

import { useEffect, useState } from "react";

import { Button } from "@composer/ui/components/button";
import type { ComposerAccountStatus } from "../../../shared/composer-account";
import { SettingsError, SettingsRow } from "./SettingsParts";

/** Shown only in builds that have a server to sign in to. */
export function AccountSettingsSection() {
  const [status, setStatus] = useState<ComposerAccountStatus | null>(null);
  const [isWaiting, setIsWaiting] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);

  useEffect(() => {
    const { account } = window.composer;
    void account.getStatus().then(setStatus);
    return account.onChange((next) => {
      setStatus(next);
      setIsWaiting(false);
      setHasFailed(false);
    });
  }, []);

  if (!status?.isAvailable) return null;

  const signIn = async () => {
    setHasFailed(false);
    try {
      await window.composer.account.signIn();
      setIsWaiting(true);
    } catch {
      setHasFailed(true);
    }
  };

  const description =
    status.email ??
    (isWaiting
      ? "Finish signing in with your browser, then come back here."
      : "Use Composer's AI without your own API keys.");

  return (
    <SettingsRow
      titleId="account-settings-title"
      title="Composer account"
      description={description}
      control={
        status.email ? (
          <Button variant="outline" size="sm" onClick={() => void window.composer.account.signOut()}>
            Sign out
          </Button>
        ) : (
          <Button size="sm" onClick={() => void signIn()}>
            {isWaiting ? "Open the browser again" : "Sign in"}
          </Button>
        )
      }
    >
      {hasFailed && (
        <SettingsError>Composer couldn’t reach its server. Check your connection and try again.</SettingsError>
      )}
    </SettingsRow>
  );
}
