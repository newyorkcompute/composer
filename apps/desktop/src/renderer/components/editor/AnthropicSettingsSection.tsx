"use client";

import { ApiKeySettingsSection } from "./ApiKeySettingsSection";

const api = {
  get: () => window.composer.settings.getAnthropic(),
  set: (apiKey: string) => window.composer.settings.setAnthropic(apiKey),
  remove: () => window.composer.settings.removeAnthropic(),
  test: () => window.composer.settings.testAnthropic(),
};

interface AnthropicSettingsSectionProps {
  onKeyChange?: () => void;
}

export function AnthropicSettingsSection({
  onKeyChange,
}: AnthropicSettingsSectionProps) {
  return (
    <ApiKeySettingsSection
      id="anthropic"
      title="Anthropic Claude"
      serviceName="Claude"
      description="For Claude in chat. Listening to your audio needs a Gemini key or your ChatGPT plan."
      note="The connection test lists Claude models and costs nothing."
      api={api}
      onKeyChange={onKeyChange}
    />
  );
}
