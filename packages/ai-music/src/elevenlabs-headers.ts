import { MAX_PROVIDER_ID_LENGTH, type MusicGenerationSuccessMetadata } from "@composer/song/music-generation-provenance";

const PROVIDER_RESPONSE_HEADER_ALLOWLIST = [
  "request-id",
  "x-request-id",
  "x-trace-id",
  "trace-id",
  "song-id",
  "x-song-id",
] as const;

function sanitizeProviderId(value: string | null): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, MAX_PROVIDER_ID_LENGTH);
}

export function extractMusicGenerationResponseMetadata(
  headers: Headers,
): Pick<
  MusicGenerationSuccessMetadata,
  "providerRequestId" | "providerTraceId" | "providerSongId"
> {
  const providerRequestId =
    sanitizeProviderId(headers.get("request-id")) ??
    sanitizeProviderId(headers.get("x-request-id"));
  const providerTraceId =
    sanitizeProviderId(headers.get("x-trace-id")) ??
    sanitizeProviderId(headers.get("trace-id"));
  const providerSongId =
    sanitizeProviderId(headers.get("song-id")) ??
    sanitizeProviderId(headers.get("x-song-id"));

  return {
    ...(providerRequestId ? { providerRequestId } : {}),
    ...(providerTraceId ? { providerTraceId } : {}),
    ...(providerSongId ? { providerSongId } : {}),
  };
}

export function redactDisallowedProviderHeaders(
  headers: Headers,
): Record<string, string> {
  const allowlisted: Record<string, string> = {};
  for (const name of PROVIDER_RESPONSE_HEADER_ALLOWLIST) {
    const value = headers.get(name);
    if (!value) continue;
    const sanitized =
      name.includes("request") || name.includes("trace") || name.includes("song")
        ? sanitizeProviderId(value)
        : value.trim().slice(0, MAX_PROVIDER_ID_LENGTH);
    if (sanitized) {
      allowlisted[name] = sanitized;
    }
  }
  return allowlisted;
}
