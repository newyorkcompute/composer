import type { ElevenLabsSettingsStatus } from "../../../shared/elevenlabs-settings";

export type ElevenLabsSettingsFeedback = {
  tone: "success" | "error";
  message: string;
};

export function elevenLabsStatusLabel(
  status: ElevenLabsSettingsStatus | null,
): string {
  if (!status) return "Checking…";
  if (status.source === "stored") return "Saved securely";
  if (status.source === "environment") return "Using .env";
  return "Not configured";
}
