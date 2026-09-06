import { z } from "zod";

export const DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1";
export const DEFAULT_OPENAI_MODEL = "gpt-5.4-mini";

const PROVIDER_MODEL_ID_PATTERN = /^[a-zA-Z0-9._:/-]+$/;

export const openAiApiKeySchema = z.string().trim().min(1).max(512);

export const openAiModelSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(
    PROVIDER_MODEL_ID_PATTERN,
    "Model id contains unsupported characters.",
  );

function isLoopbackHost(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  return (
    normalized === "localhost" ||
    normalized === "127.0.0.1" ||
    normalized === "[::1]"
  );
}

function normalizeHostname(hostname: string): string {
  return hostname.replace(/^\[/, "").replace(/\]$/, "").toLowerCase();
}

export function isBlockedMetadataHost(hostname: string): boolean {
  const normalized = normalizeHostname(hostname);
  return (
    normalized === "169.254.169.254" ||
    normalized === "fd00:ec2::254" ||
    normalized === "metadata.google.internal"
  );
}

function stripTrailingSlashes(value: string): string {
  return value.replace(/\/+$/, "");
}

export const openAiBaseUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .transform(stripTrailingSlashes)
  .superRefine((value, ctx) => {
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Base URL must be a valid URL.",
      });
      return;
    }

    if (parsed.username || parsed.password) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Base URL must not include credentials.",
      });
    }
    if (parsed.search || parsed.hash) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Base URL must not include query parameters or fragments.",
      });
    }
    if (
      parsed.protocol !== "https:" &&
      !(parsed.protocol === "http:" && isLoopbackHost(parsed.hostname))
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "Base URL must use HTTPS except for localhost loopback hosts.",
      });
    }
    if (isBlockedMetadataHost(parsed.hostname)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Base URL host is not allowed.",
      });
    }
  });

export const openAiStoredConfigSchema = z
  .object({
    apiKey: openAiApiKeySchema,
    baseURL: openAiBaseUrlSchema.optional(),
    model: openAiModelSchema.optional(),
  })
  .strict();

export type OpenAiStoredConfig = z.infer<typeof openAiStoredConfigSchema>;

export const openAiSetInputSchema = z
  .object({
    apiKey: openAiApiKeySchema,
    baseURL: openAiBaseUrlSchema.optional(),
    model: openAiModelSchema.optional(),
  })
  .strict();

export type OpenAiSetInput = z.infer<typeof openAiSetInputSchema>;

export type OpenAiCredentialSource = "stored" | "environment" | "none";

export interface OpenAiSettingsStatus {
  configured: boolean;
  source: OpenAiCredentialSource;
  secureStorageAvailable: boolean;
  /** Normalized effective base URL (no credentials, query, or hash). */
  baseURL: string;
  model: string;
  customBaseUrl: boolean;
  configurationError?: string;
}

export interface OpenAiConnectionTestResult {
  ok: true;
}

export interface OpenAiResolvedConfig {
  apiKey: string;
  baseURL: string;
  model: string;
}

export const OPENAI_CONNECTION_TEST_TIMEOUT_MS = 10_000;
