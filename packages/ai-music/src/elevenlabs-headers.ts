import { MAX_PROVIDER_ID_LENGTH, type MusicGenerationSuccessMetadata } from "@composer/song/music-generation-provenance";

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
