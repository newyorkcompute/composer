"use client";

import { Button } from "@composer/ui/components/button";
import type { AgentAvailabilityState } from "@/hooks/useAgentAvailability";
import { CHAT_PROVIDER_NAMES } from "@composer/assistant/chat-models";

export const AGENT_AVAILABILITY_MESSAGE_ID = "composer-agent-availability-message";

interface AgentAvailabilityBannerProps {
  availability: AgentAvailabilityState;
  refresh: () => Promise<void>;
  onOpenSettings?: () => void;
}

export function AgentAvailabilityBanner({
  availability,
  refresh,
  onOpenSettings,
}: AgentAvailabilityBannerProps) {
  if (availability.status === "loading") {
    return (
      <div
        id={AGENT_AVAILABILITY_MESSAGE_ID}
        className="border-t border-border px-4 py-2 text-xs text-muted-foreground"
        role="status"
        aria-live="polite"
      >
        Checking chat settings…
      </div>
    );
  }

  if (availability.status === "unconfigured") {
    return (
      <div
        id={AGENT_AVAILABILITY_MESSAGE_ID}
        className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2 text-xs text-muted-foreground"
        role="status"
      >
        <span>
          {availability.providerId
            ? `Add your ${CHAT_PROVIDER_NAMES[availability.providerId]} API key in Settings to use Composer chat.`
            : "Add an OpenAI, Claude or Gemini API key in Settings to use Composer chat."}
        </span>
        {onOpenSettings && (
          <Button type="button" size="xs" variant="secondary" onClick={onOpenSettings}>
            Open Settings
          </Button>
        )}
      </div>
    );
  }

  if (availability.status === "error") {
    return (
      <div
        id={AGENT_AVAILABILITY_MESSAGE_ID}
        className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2 text-xs text-destructive"
        role="alert"
      >
        <span>{availability.message}</span>
        <div className="flex gap-2">
          <Button type="button" size="xs" variant="ghost" onClick={() => void refresh()}>
            Retry
          </Button>
          {onOpenSettings && (
            <Button type="button" size="xs" variant="secondary" onClick={onOpenSettings}>
              Open Settings
            </Button>
          )}
        </div>
      </div>
    );
  }

  return null;
}
