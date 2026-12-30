"use client";

import { Button } from "@composer/ui/components/button";
import type { AgentAvailabilityState } from "@/hooks/useAgentAvailability";
import { CHAT_PROVIDER_NAMES, CHATGPT_PLAN, type ChatSourceId } from "@composer/assistant/chat-models";

export const AGENT_AVAILABILITY_MESSAGE_ID = "composer-agent-availability-message";

function missingMessage(providerId: ChatSourceId): string {
  return providerId === CHATGPT_PLAN
    ? "You’re signed out of ChatGPT. Sign in again in Settings, or pick another model below."
    : `Add your ${CHAT_PROVIDER_NAMES[providerId]} API key in Settings, or pick another model below.`;
}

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
        <span>{missingMessage(availability.providerId)}</span>
        {onOpenSettings && (
          <Button type="button" size="xs" variant="secondary" onClick={onOpenSettings}>
            Open settings
          </Button>
        )}
      </div>
    );
  }

  if (availability.status === "error") {
    return (
      <div
        id={AGENT_AVAILABILITY_MESSAGE_ID}
        className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2 text-xs text-danger"
        role="alert"
      >
        <span>{availability.message}</span>
        <div className="flex gap-2">
          <Button type="button" size="xs" variant="ghost" onClick={() => void refresh()}>
            Retry
          </Button>
          {onOpenSettings && (
            <Button type="button" size="xs" variant="secondary" onClick={onOpenSettings}>
              Open settings
            </Button>
          )}
        </div>
      </div>
    );
  }

  return null;
}
