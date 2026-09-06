import type { OpenAiSettingsStatus } from "../../../shared/openai-settings";

export type OpenAiSettingsFeedback = {
  tone: "success" | "error";
  message: string;
};

export function openAiStatusLabel(status: OpenAiSettingsStatus | null): string {
  if (!status) return "Loading";
  if (!status.configured) {
    return status.configurationError ? "Misconfigured" : "Not configured";
  }
  if (status.source === "stored") return "Saved key";
  if (status.source === "environment") return "Environment variable";
  return "Configured";
}
