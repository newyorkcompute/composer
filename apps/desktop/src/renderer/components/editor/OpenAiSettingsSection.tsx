"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  type OpenAiSettingsStatus,
} from "../../../shared/openai-settings";
import type { OpenAiSettingsFeedback } from "./openai-settings-ui";
import {
  OpenAiApiKeyField,
  OpenAiOptionalFields,
  OpenAiSettingsActions,
  OpenAiSettingsFeedbackBanner,
  OpenAiSettingsHeader,
} from "./OpenAiSettingsParts";

interface OpenAiSettingsSectionProps {
  onChange?: () => void;
}

function hydrateOptionalFields(
  status: OpenAiSettingsStatus,
  setBaseURL: (value: string) => void,
  setModel: (value: string) => void,
) {
  setBaseURL(status.baseURL);
  setModel(status.model);
}

export function OpenAiSettingsSection({
  onChange,
}: OpenAiSettingsSectionProps) {
  const [status, setStatus] = useState<OpenAiSettingsStatus | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [baseURL, setBaseURL] = useState("");
  const [model, setModel] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [feedback, setFeedback] = useState<OpenAiSettingsFeedback | null>(null);
  const statusRef = useRef<OpenAiSettingsStatus | null>(null);

  const notifyEffectiveChange = useCallback(
    (nextStatus: OpenAiSettingsStatus) => {
      const previous = statusRef.current;
      if (
        previous?.configured !== nextStatus.configured ||
        previous?.source !== nextStatus.source ||
        previous?.model !== nextStatus.model ||
        previous?.baseURL !== nextStatus.baseURL
      ) {
        onChange?.();
      }
      statusRef.current = nextStatus;
    },
    [onChange],
  );

  const applyStatus = useCallback((nextStatus: OpenAiSettingsStatus) => {
    setStatus(nextStatus);
    hydrateOptionalFields(nextStatus, setBaseURL, setModel);
  }, []);

  const loadStatus = useCallback(async () => {
    const nextStatus = await window.composer.settings.getOpenAi();
    applyStatus(nextStatus);
    statusRef.current = nextStatus;
    return nextStatus;
  }, [applyStatus]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- only sets state once the main process answers
    void loadStatus().catch((error: unknown) => {
      setFeedback({
        tone: "error",
        message:
          error instanceof Error
            ? error.message
            : "Could not load OpenAI settings.",
      });
    });
  }, [loadStatus]);

  const busy = isSaving || isTesting || isRemoving;

  const buildOptionalSaveFields = () => {
    const trimmedBaseURL = baseURL.trim();
    const trimmedModel = model.trim();
    return {
      ...(trimmedBaseURL ? { baseURL: trimmedBaseURL } : {}),
      ...(trimmedModel ? { model: trimmedModel } : {}),
    };
  };

  const saveConfig = async () => {
    const trimmedKey = apiKey.trim();
    if (!trimmedKey || busy) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      const nextStatus = await window.composer.settings.setOpenAi({
        apiKey: trimmedKey,
        ...buildOptionalSaveFields(),
      });
      applyStatus(nextStatus);
      notifyEffectiveChange(nextStatus);
      setApiKey("");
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
      await window.composer.settings.testOpenAi();
      setFeedback({
        tone: "success",
        message: "OpenAI connection test succeeded.",
      });
    } catch (error) {
      setFeedback({
        tone: "error",
        message:
          error instanceof Error
            ? error.message
            : "OpenAI connection test failed.",
      });
    } finally {
      setIsTesting(false);
    }
  };

  const removeConfig = async () => {
    if (status?.source !== "stored" || busy) return;
    setIsRemoving(true);
    setFeedback(null);
    try {
      const nextStatus = await window.composer.settings.removeOpenAi();
      applyStatus(nextStatus);
      notifyEffectiveChange(nextStatus);
      setApiKey("");
      setFeedback({
        tone: "success",
        message:
          nextStatus.source === "environment"
            ? "Saved key removed. Composer is using the environment variable."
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
      aria-labelledby="openai-settings-title"
    >
      <OpenAiSettingsHeader status={status} />
      <OpenAiApiKeyField
        apiKey={apiKey}
        status={status}
        busy={busy}
        onApiKeyChange={setApiKey}
        onSubmit={() => void saveConfig()}
      />
      <OpenAiOptionalFields
        baseURL={baseURL}
        model={model}
        busy={busy}
        onBaseUrlChange={setBaseURL}
        onModelChange={setModel}
      />
      <OpenAiSettingsFeedbackBanner feedback={feedback} />
      <OpenAiSettingsActions
        status={status}
        busy={busy}
        isSaving={isSaving}
        isTesting={isTesting}
        isRemoving={isRemoving}
        canSave={
          Boolean(apiKey.trim()) && status?.secureStorageAvailable !== false
        }
        onSave={() => void saveConfig()}
        onTest={() => void testConnection()}
        onRemove={() => void removeConfig()}
      />
    </section>
  );
}
