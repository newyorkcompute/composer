import { z } from "zod";

/** Settings of a service that needs nothing but an API key: Gemini and Claude. */
export const apiKeySchema = z.string().trim().min(1).max(512);

export interface ApiKeySettingsStatus {
  configured: boolean;
  source: "stored" | "environment" | "none";
  secureStorageAvailable: boolean;
  /** Why the saved settings can't be used. */
  configurationError?: string;
}

export interface ApiKeyConnectionTestResult {
  ok: true;
}
