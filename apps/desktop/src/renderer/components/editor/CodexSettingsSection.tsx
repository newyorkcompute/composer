"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@composer/ui/components/button";
import { refreshMusicProviderSelection } from "@/hooks/music-provider-selection";
import { errorMessage } from "@/lib/ipc-error-message";
import type { CodexStatus } from "../../../shared/codex";
import { SettingsError, SettingsRow } from "./SettingsParts";

/** Lets Composer use the Codex that is signed in on this computer, or stops that. */
export function CodexSettingsSection({ onChange }: { onChange?: () => void }) {
  const [status, setStatus] = useState<CodexStatus | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Another window can have changed it. What this one is changing is newer than that.
  useEffect(() => {
    if (isBusy) return;
    const check = () => void window.composer.settings.getCodex().then(setStatus);
    check();
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, [isBusy]);

  const change = async (work: () => Promise<CodexStatus>) => {
    setIsBusy(true);
    setError(null);
    await work()
      .then(setStatus)
      .catch((reason: unknown) => setError(errorMessage(reason, "Could not connect to Codex.")))
      .finally(() => setIsBusy(false));
    onChange?.();
    void refreshMusicProviderSelection();
  };

  const { connectCodex, disconnectCodex } = window.composer.settings;
  return (
    <SettingsRow
      titleId="codex-settings-title"
      title="ChatGPT plan"
      description="Chat, music without singing, listening and dictation on your own ChatGPT plan, without a key. Uses the Codex that is signed in on this computer."
      control={
        status && (
          <Button
            variant={status.configured ? "outline" : "default"}
            size="sm"
            disabled={isBusy}
            onClick={() => void change(status.configured ? disconnectCodex : connectCodex)}
          >
            {isBusy && <Loader2 className="animate-spin" />}
            {status.configured ? "Disconnect" : "Connect"}
          </Button>
        )
      }
    >
      {error && <SettingsError>{error}</SettingsError>}
    </SettingsRow>
  );
}
