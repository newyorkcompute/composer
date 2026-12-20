import type { GeminiSettingsStatus } from "../../../shared/gemini-settings";

export type GeminiSettingsFeedback = {
  tone: "success" | "error";
  message: string;
};

export function geminiStatusLabel(status: GeminiSettingsStatus | null): string {
  if (!status) return "Checking…";
  if (status.source === "stored") return "Saved securely";
  if (status.source === "environment") return "Using .env";
  return "Not configured";
}
