import {
  createFetchAbortSignal,
  readResponseJsonWithAbort,
  throwIfMusicCancelled,
} from "@composer/ai-music/elevenlabs-request";
import { MusicCancelledError } from "@composer/ai-music/errors";
import {
  extractRequestId,
  formatMusicProviderErrorMessage,
  parseMusicProviderDiagnostics,
  redactApiKey,
} from "@composer/ai-music/elevenlabs-diagnostics";
import {
  buildFinetuneListQuery,
  createMusicFinetuneCreateConfirmationRequiredEnvelope,
  createMusicFinetuneProviderFailureEnvelope,
  isFinetuneProfileNotFoundFailure,
  mapProviderFinetune,
  mapProviderFinetuneListPage,
  musicFinetuneCreateRequestSchema,
  musicFinetuneListFilterSchema,
  musicFinetuneUpdateRequestSchema,
  type MusicFinetune,
  type MusicFinetuneCreateConfirmationRequiredEnvelope,
  type MusicFinetuneListPage,
  type MusicFinetuneProviderFailureEnvelope,
} from "@composer/desktop/shared/music-finetune-schema";
import {
  ELEVENLABS_MUSIC_FINETUNES_URL,
  FINETUNE_CREATE_TIMEOUT_MS,
  FINETUNE_REQUEST_TIMEOUT_MS,
} from "@composer/desktop/shared/music-finetune-constants";
import { ELEVENLABS_MUSIC_MODEL_ID } from "@composer/song/music-generation-provenance";
import {
  FinetuneTrainingValidationError,
  validateFinetuneTrainingFiles,
} from "@composer/desktop/shared/music-finetune-training-validation";
import type { ElevenLabsSettingsService } from "./elevenlabs-settings-service";
import type { FinetuneTrainingFile } from "./music-finetune-training-picker";

export type MusicFinetuneServiceDeps = {
  fetch?: typeof fetch;
  signal?: AbortSignal;
};

function toFinetuneFailure(
  message: string,
  options?: { requestId?: string; httpStatus?: number },
): MusicFinetuneProviderFailureEnvelope {
  return createMusicFinetuneProviderFailureEnvelope(message, options);
}

type FinetuneResult =
  | { ok: true; body: unknown; headers: Headers }
  | { ok: false; failure: MusicFinetuneProviderFailureEnvelope }
  | MusicCancelledError;

async function requestFinetunes(
  path: string,
  init: { method: string; headers?: Record<string, string>; body?: string | FormData },
  apiKey: string,
  deps: MusicFinetuneServiceDeps,
  timeoutMs = FINETUNE_REQUEST_TIMEOUT_MS,
): Promise<FinetuneResult> {
  const { signal, dispose } = createFetchAbortSignal(deps.signal, timeoutMs);
  try {
    throwIfMusicCancelled(deps.signal);
    const response = await (deps.fetch ?? fetch)(`${ELEVENLABS_MUSIC_FINETUNES_URL}${path}`, {
      ...init,
      headers: { ...init.headers, "xi-api-key": apiKey },
      signal,
    });
    const body = await readResponseJsonWithAbort(response, signal, deps.signal).catch(
      (error: unknown) => {
        // Deleting answers with an empty body.
        if (error instanceof SyntaxError) return undefined;
        throw error;
      },
    );
    if (response.ok) return { ok: true, body, headers: response.headers };

    const diagnostics = parseMusicProviderDiagnostics(response.status, body, response.headers);
    return {
      ok: false,
      failure: toFinetuneFailure(
        redactApiKey(formatMusicProviderErrorMessage(diagnostics), apiKey),
        { requestId: diagnostics.requestId, httpStatus: diagnostics.status },
      ),
    };
  } catch {
    // The error's own text could contain the API key, so it is never shown.
    if (deps.signal?.aborted) return new MusicCancelledError();
    return {
      ok: false,
      failure: toFinetuneFailure(
        signal.aborted
          ? "ElevenLabs sound profile request timed out."
          : "ElevenLabs sound profile request failed.",
      ),
    };
  } finally {
    dispose();
  }
}

function readFinetune(
  result: FinetuneResult,
): MusicFinetune | MusicFinetuneProviderFailureEnvelope | MusicCancelledError {
  if (result instanceof MusicCancelledError) return result;
  if (!result.ok) return result.failure;
  return (
    mapProviderFinetune(result.body) ??
    toFinetuneFailure("ElevenLabs returned an invalid sound profile.", {
      requestId: extractRequestId(result.body, result.headers),
    })
  );
}

export class MusicFinetuneService {
  constructor(
    private readonly settings: ElevenLabsSettingsService,
    private readonly deps: MusicFinetuneServiceDeps = {},
  ) {}

  withSignal(signal?: AbortSignal): MusicFinetuneService {
    return new MusicFinetuneService(this.settings, { ...this.deps, signal });
  }

  async listFinetunes(
    input: unknown,
  ): Promise<
    MusicFinetuneListPage | MusicFinetuneProviderFailureEnvelope | MusicCancelledError
  > {
    const filter = musicFinetuneListFilterSchema.parse(input);
    const apiKey = await this.settings.resolveApiKey();

    const query = buildFinetuneListQuery(filter);
    const result = await requestFinetunes(
      `?${query.toString()}`,
      { method: "GET" },
      apiKey,
      this.deps,
    );

    if (result instanceof MusicCancelledError) {
      return result;
    }
    if (!result.ok) {
      return result.failure;
    }

    const page = mapProviderFinetuneListPage(result.body);
    if (!page) {
      return toFinetuneFailure(
        "ElevenLabs returned an invalid sound profile list.",
        {
          requestId: extractRequestId(result.body, result.headers),
        },
      );
    }
    return page;
  }

  async getFinetune(
    id: string,
  ): Promise<
    MusicFinetune | MusicFinetuneProviderFailureEnvelope | MusicCancelledError
  > {
    const apiKey = await this.settings.resolveApiKey();

    const result = await requestFinetunes(
      `/${encodeURIComponent(id.trim())}`,
      { method: "GET" },
      apiKey,
      this.deps,
    );

    return readFinetune(result);
  }

  async updateFinetune(
    input: unknown,
  ): Promise<
    MusicFinetune | MusicFinetuneProviderFailureEnvelope | MusicCancelledError
  > {
    const request = musicFinetuneUpdateRequestSchema.parse(input);
    const apiKey = await this.settings.resolveApiKey();

    const body: Record<string, unknown> = {};
    if (request.name !== undefined) {
      body.name = request.name;
    }
    if (request.primaryGenre !== undefined) {
      body.primary_genre = request.primaryGenre;
    }
    if (request.tags !== undefined) {
      body.tags = request.tags;
    }
    if (request.visibility !== undefined) {
      body.visibility = request.visibility;
    }

    const result = await requestFinetunes(
      `/${encodeURIComponent(request.id)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
      apiKey,
      this.deps,
    );

    return readFinetune(result);
  }

  async deleteFinetune(
    id: string,
  ): Promise<
    { deleted: true } | MusicFinetuneProviderFailureEnvelope | MusicCancelledError
  > {
    const apiKey = await this.settings.resolveApiKey();

    const result = await requestFinetunes(
      `/${encodeURIComponent(id.trim())}`,
      { method: "DELETE" },
      apiKey,
      this.deps,
    );

    if (result instanceof MusicCancelledError) {
      return result;
    }
    if (!result.ok) {
      if (isFinetuneProfileNotFoundFailure(result.failure)) {
        return { deleted: true };
      }
      return result.failure;
    }
    return { deleted: true };
  }

  async createFinetune(
    input: unknown,
    trainingFiles: FinetuneTrainingFile[],
  ): Promise<
    | MusicFinetune
    | MusicFinetuneCreateConfirmationRequiredEnvelope
    | MusicFinetuneProviderFailureEnvelope
    | MusicCancelledError
  > {
    const request = musicFinetuneCreateRequestSchema.parse(input);

    if (!request.confirmOwnership || !request.confirmTrainingCost) {
      return createMusicFinetuneCreateConfirmationRequiredEnvelope();
    }

    const apiKey = await this.settings.resolveApiKey();

    let validatedTrainingFiles: FinetuneTrainingFile[];
    try {
      validatedTrainingFiles = validateFinetuneTrainingFiles(trainingFiles);
    } catch (error) {
      if (error instanceof FinetuneTrainingValidationError) {
        return toFinetuneFailure(error.message);
      }
      throw error;
    }

    const formData = new FormData();
    formData.append("name", request.name);
    formData.append("primary_genre", request.primaryGenre);
    formData.append("visibility", request.visibility);
    formData.append("model_id", request.modelId ?? ELEVENLABS_MUSIC_MODEL_ID);
    if (request.tags) {
      for (const tag of request.tags) {
        formData.append("tags", tag);
      }
    }
    for (const file of validatedTrainingFiles) {
      formData.append(
        "files",
        new Blob([Buffer.from(file.bytes)], { type: file.mimeType }),
        file.fileName,
      );
    }

    return readFinetune(
      await requestFinetunes(
        "",
        { method: "POST", body: formData },
        apiKey,
        this.deps,
        FINETUNE_CREATE_TIMEOUT_MS,
      ),
    );
  }
}
