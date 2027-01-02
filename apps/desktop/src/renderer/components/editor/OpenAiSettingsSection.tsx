"use client";

import { useCallback, useState } from "react";

import { Field, FieldHint, FieldLabel } from "@composer/ui/components/field";
import { Input } from "@composer/ui/components/input";
import { DEFAULT_OPENAI_BASE_URL, type OpenAiSettingsStatus } from "../../../shared/openai-settings";
import { DEFAULT_OPENAI_MODEL } from "@composer/assistant/chat-models";
import { ApiKeySettingsSection } from "./ApiKeySettingsSection";

interface OpenAiSettingsSectionProps {
  onKeyChange?: () => void;
}

export function OpenAiSettingsSection({ onKeyChange }: OpenAiSettingsSectionProps) {
  const [baseURL, setBaseURL] = useState("");
  const [model, setModel] = useState("");

  const showFields = useCallback((status: OpenAiSettingsStatus) => {
    setBaseURL(status.baseURL);
    setModel(status.model);
    return status;
  }, []);
  const get = useCallback(
    async () => showFields(await window.composer.settings.getOpenAi()),
    [showFields],
  );

  return (
    <ApiKeySettingsSection
      id="openai"
      title="OpenAI"
      serviceName="OpenAI"
      description="For GPT models in chat. Listening to your audio needs a Gemini key or your ChatGPT plan."
      note="Custom endpoints receive your API key. HTTP is allowed only for localhost loopback hosts; all other endpoints must use HTTPS."
      api={{
        get,
        set: async (apiKey) =>
          showFields(
            await window.composer.settings.setOpenAi({
              apiKey,
              ...(baseURL.trim() ? { baseURL: baseURL.trim() } : {}),
              ...(model.trim() ? { model: model.trim() } : {}),
            }),
          ),
        remove: async () => showFields(await window.composer.settings.removeOpenAi()),
        test: () => window.composer.settings.testOpenAi(),
      }}
      onKeyChange={onKeyChange}
    >
      <div className="mt-4 grid grid-cols-2 gap-4">
        <Field>
          <FieldLabel>Base URL (optional)</FieldLabel>
          <Input
            value={baseURL}
            onChange={(event) => setBaseURL(event.target.value)}
            placeholder={DEFAULT_OPENAI_BASE_URL}
            autoComplete="off"
            spellCheck={false}
            mono
            textSize="sm"
          />
        </Field>
        <Field>
          <FieldLabel>Model (optional)</FieldLabel>
          <Input
            value={model}
            onChange={(event) => setModel(event.target.value)}
            placeholder={DEFAULT_OPENAI_MODEL}
            autoComplete="off"
            spellCheck={false}
            mono
            textSize="sm"
          />
          <FieldHint>Listed first under OpenAI in the chat model picker.</FieldHint>
        </Field>
      </div>
    </ApiKeySettingsSection>
  );
}
