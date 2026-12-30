"use client";

import { Button } from "@composer/ui/components/button";
import { FINISH_SIGN_IN, useComposerSignIn } from "@/hooks/useComposerSignIn";
import { AccountPageButton } from "./AccountPageButton";
import { SettingsError, SettingsRow } from "./SettingsParts";

/** Shown only in builds that have a server to sign in to. */
export function AccountSettingsSection() {
  const { status, isWaiting, error, signIn } = useComposerSignIn();

  if (!status?.isAvailable) return null;

  const description =
    status.email ??
    (isWaiting
      ? FINISH_SIGN_IN
      : "Use Composer's AI without your own API keys.");

  return (
    <SettingsRow
      titleId="account-settings-title"
      title="Composer account"
      description={description}
      control={
        status.email ? (
          <div className="flex gap-2">
            <AccountPageButton size="sm" />
            <Button variant="outline" size="sm" onClick={() => void window.composer.account.signOut()}>
              Sign out
            </Button>
          </div>
        ) : (
          <Button size="sm" onClick={() => void signIn()}>
            {isWaiting ? "Open the browser again" : "Sign in"}
          </Button>
        )
      }
    >
      {error && <SettingsError>{error}</SettingsError>}
    </SettingsRow>
  );
}
