"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import type { AgentStatus } from "../../../shared/agent-chat";
import {
  CHAT_PROVIDER_IDS,
  CHAT_PROVIDER_NAMES,
  type ChatProviderId,
} from "../../../shared/chat-provider";

interface ChatProviderSettingsSectionProps {
  /** Changes whenever a key is saved or removed. */
  refreshToken: number;
  onChange?: () => void;
}

export function ChatProviderSettingsSection({
  refreshToken,
  onChange,
}: ChatProviderSettingsSectionProps) {
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    window.composer.agent.status().then(
      (next) => {
        if (!cancelled) setStatus(next);
      },
      () => {
        if (!cancelled) setError("Could not load the chat provider.");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [refreshToken]);

  const select = async (providerId: ChatProviderId) => {
    setIsSaving(true);
    setError(null);
    try {
      setStatus(await window.composer.settings.setChatProvider(providerId));
      onChange?.();
    } catch {
      setError("Could not change the chat provider.");
    } finally {
      setIsSaving(false);
    }
  };

  const activeProviderId = status?.providerId ?? null;

  return (
    <section
      className="rounded-lg border border-border bg-black/15 p-4"
      aria-labelledby="chat-provider-settings-title"
    >
      <h2 id="chat-provider-settings-title" className="text-sm font-medium">
        Chat provider
      </h2>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        Gemini uses the same key as Lyria and needs a paid key.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {CHAT_PROVIDER_IDS.map((providerId) => (
          <Button
            key={providerId}
            type="button"
            size="sm"
            variant={activeProviderId === providerId ? "default" : "outline"}
            aria-pressed={activeProviderId === providerId}
            disabled={isSaving}
            onClick={() => void select(providerId)}
          >
            {CHAT_PROVIDER_NAMES[providerId]}
          </Button>
        ))}
      </div>
      {status && activeProviderId && !status.configured && (
        <p className="mt-3 text-xs text-muted-foreground" role="status">
          Add your {CHAT_PROVIDER_NAMES[activeProviderId]} API key below to use
          chat.
        </p>
      )}
      {error && (
        <p className="mt-3 text-xs text-(--red)" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
