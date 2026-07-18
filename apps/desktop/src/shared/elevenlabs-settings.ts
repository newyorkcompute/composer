import { z } from "zod";

export const elevenLabsApiKeySchema = z.string().trim().min(1).max(512);

export type ElevenLabsCredentialSource =
  | "stored"
  | "environment"
  | "none";

export interface ElevenLabsSettingsStatus {
  configured: boolean;
  source: ElevenLabsCredentialSource;
  secureStorageAvailable: boolean;
}

export interface ElevenLabsConnectionTestResult {
  ok: true;
}
