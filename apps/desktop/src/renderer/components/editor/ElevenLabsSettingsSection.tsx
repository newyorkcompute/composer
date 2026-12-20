"use client";

import { useEffect, useState } from "react";

import type { ElevenLabsSettingsStatus } from "../../../shared/elevenlabs-settings";
import type { ElevenLabsSettingsFeedback } from "./elevenlabs-settings-ui";
import { refreshMusicProviderSelection } from "@/hooks/music-provider-selection";
import {
  ElevenLabsApiKeyField,
  ElevenLabsSettingsActions,
  ElevenLabsSettingsFeedbackBanner,
  ElevenLabsSettingsHeader,
} from "./ElevenLabsSettingsParts";

interface ElevenLabsSettingsSectionProps {
  onConfiguredChange?: (configured: boolean) => void;
}

export function ElevenLabsSettingsSection({
  onConfiguredChange,
}: ElevenLabsSettingsSectionProps) {
  const [status, setStatus] = useState<ElevenLabsSettingsStatus | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [feedback, setFeedback] = useState<ElevenLabsSettingsFeedback | null>(
    null,
  );

  useEffect(() => {
    void window.composer.settings
      .getElevenLabs()
      .then((nextStatus) => {
        setStatus(nextStatus);
        onConfiguredChange?.(nextStatus.configured);
        void refreshMusicProviderSelection();
      })
      .catch((error: unknown) => {
        setFeedback({
          tone: "error",
          message:
            error instanceof Error
              ? error.message
              : "Could not load ElevenLabs settings.",
        });
      });
  }, [onConfiguredChange]);

  const busy = isSaving || isTesting || isRemoving;

  const saveApiKey = async () => {
    const trimmed = apiKey.trim();
    if (!trimmed || busy) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      const nextStatus =
        await window.composer.settings.setElevenLabs(trimmed);
      setStatus(nextStatus);
      onConfiguredChange?.(nextStatus.configured);
      setApiKey("");
      void refreshMusicProviderSelection();
      setFeedback({
        tone: "success",
        message: "API key saved in encrypted local storage.",
      });
    } catch (error) {
      setFeedback({
        tone: "error",
        message:
          error instanceof Error ? error.message : "Could not save API key.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const testConnection = async () => {
    if (!status?.configured || busy) return;
    setIsTesting(true);
    setFeedback(null);
    try {
      await window.composer.settings.testElevenLabs();
      setFeedback({
        tone: "success",
        message: "ElevenLabs Music generation succeeded.",
      });
    } catch (error) {
      setFeedback({
        tone: "error",
        message:
          error instanceof Error
            ? error.message
            : "ElevenLabs connection test failed.",
      });
    } finally {
      setIsTesting(false);
    }
  };

  const removeApiKey = async () => {
    if (status?.source !== "stored" || busy) return;
    setIsRemoving(true);
    setFeedback(null);
    try {
      const nextStatus =
        await window.composer.settings.removeElevenLabs();
      setStatus(nextStatus);
      onConfiguredChange?.(nextStatus.configured);
      setApiKey("");
      void refreshMusicProviderSelection();
      setFeedback({
        tone: "success",
        message:
          nextStatus.source === "environment"
            ? "Saved key removed. Composer is using the development .env key."
            : "Saved API key removed.",
      });
    } catch (error) {
      setFeedback({
        tone: "error",
        message:
          error instanceof Error
            ? error.message
            : "Could not remove API key.",
      });
    } finally {
      setIsRemoving(false);
    }
  };

  return (
    <section
      className="rounded-lg border border-border bg-black/15 p-4"
      aria-labelledby="elevenlabs-settings-title"
    >
      <ElevenLabsSettingsHeader status={status} />
      <ElevenLabsApiKeyField
        apiKey={apiKey}
        status={status}
        busy={busy}
        onApiKeyChange={setApiKey}
        onSubmit={() => void saveApiKey()}
      />
      <ElevenLabsSettingsFeedbackBanner feedback={feedback} />
      <ElevenLabsSettingsActions
        status={status}
        busy={busy}
        isSaving={isSaving}
        isTesting={isTesting}
        isRemoving={isRemoving}
        canSave={Boolean(apiKey.trim()) && status?.secureStorageAvailable !== false}
        onSave={() => void saveApiKey()}
        onTest={() => void testConnection()}
        onRemove={() => void removeApiKey()}
      />
    </section>
  );
}
