import { z } from "zod";

export const geminiApiKeySchema = z.string().trim().min(1).max(512);

export type GeminiCredentialSource = "stored" | "environment" | "none";

export interface GeminiSettingsStatus {
  configured: boolean;
  source: GeminiCredentialSource;
  secureStorageAvailable: boolean;
}

export interface GeminiConnectionTestResult {
  ok: true;
}
