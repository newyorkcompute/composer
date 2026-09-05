import { MusicCancelledError } from "@composer/desktop/shared/music-errors";
import { MusicGenerationError } from "@composer/desktop/shared/music-generation-failure";
import {
  extractRequestId,
  formatMusicProviderErrorMessage,
  parseMusicProviderDiagnostics,
  redactApiKey,
} from "@composer/desktop/shared/music-provider-diagnostics";
import {
  buildFinetuneListQuery,
  createMusicFinetuneCreateConfirmationRequiredEnvelope,
  createMusicFinetuneProviderFailureEnvelope,
  isMusicFinetuneCreateConfirmationRequiredEnvelope,
  mapProviderFinetune,
  mapProviderFinetuneListPage,
  musicFinetuneCreateRequestSchema,
  musicFinetuneListFilterSchema,
  musicFinetuneUpdateRequestSchema,
  type MusicFinetune,
  type MusicFinetuneCreateConfirmationRequiredEnvelope,
  type MusicFinetuneCreateRequest,
  type MusicFinetuneListFilter,
  type MusicFinetuneListPage,
  type MusicFinetuneProviderFailureEnvelope,
  type MusicFinetuneUpdateRequest,
} from "@composer/desktop/shared/music-finetune-schema";
import {
  ELEVENLABS_MUSIC_FINETUNES_URL,
  FINETUNE_CREATE_TIMEOUT_MS,
  FINETUNE_REQUEST_TIMEOUT_MS,
} from "@composer/desktop/shared/music-finetune-constants";
import {
  FinetuneTrainingValidationError,
  validateFinetuneTrainingFiles,
} from "@composer/desktop/shared/music-finetune-training-validation";
import type { ElevenLabsSettingsService } from "./elevenlabs-settings-service";
import { MusicNotConfiguredError } from "./music-service";
import type { FinetuneTrainingFile } from "./music-finetune-training-picker";

export type MusicFinetuneServiceDeps = {
  fetch?: typeof fetch;
  signal?: AbortSignal;
  now?: () => number;
};

export type MusicFinetuneCreateOutcome =
  | MusicFinetune
  | MusicFinetuneCreateConfirmationRequiredEnvelope
  | MusicFinetuneProviderFailureEnvelope;

function throwIfCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new MusicCancelledError();
  }
}

function createFetchAbortSignal(
  externalSignal: AbortSignal | undefined,
  timeoutMs: number,
): { signal: AbortSignal; dispose: () => void } {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener("abort", onExternalAbort, { once: true });
  return {
    signal: controller.signal,
    dispose: () => {
      clearTimeout(timeout);
      externalSignal?.removeEventListener("abort", onExternalAbort);
    },
  };
}

async function readResponseJsonWithAbort(
  response: Response,
  signal: AbortSignal,
  externalSignal?: AbortSignal,
): Promise<unknown> {
  throwIfCancelled(externalSignal);
  const text = await response.text();
  throwIfCancelled(externalSignal);
  if (!text.trim()) {
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function toFinetuneFailure(
  message: string,
  options?: { requestId?: string; httpStatus?: number },
): MusicFinetuneProviderFailureEnvelope {
  return createMusicFinetuneProviderFailureEnvelope(message, options);
}

function normalizeFinetuneError(
  error: unknown,
  apiKey: string,
): MusicFinetuneProviderFailureEnvelope | MusicCancelledError {
  if (error instanceof MusicCancelledError) {
    return error;
  }
  if (error instanceof MusicGenerationError) {
    return toFinetuneFailure(redactApiKey(error.message, apiKey), {
      requestId: error.requestId,
    });
  }
  if (error instanceof Error) {
    return toFinetuneFailure(
      redactApiKey(error.message, apiKey) === error.message
        ? "ElevenLabs sound profile request failed."
        : "ElevenLabs sound profile request failed.",
    );
  }
  return toFinetuneFailure("ElevenLabs sound profile request failed.");
}

async function fetchFinetuneJson(
  url: string,
  init: RequestInit,
  options: {
    apiKey: string;
    signal?: AbortSignal;
    timeoutMs?: number;
    fetch?: typeof fetch;
  },
): Promise<
  | { ok: true; body: unknown; headers: Headers }
  | { ok: false; failure: MusicFinetuneProviderFailureEnvelope }
  | MusicCancelledError
> {
  const fetchFn = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? FINETUNE_REQUEST_TIMEOUT_MS;
  const { signal, dispose } = createFetchAbortSignal(options.signal, timeoutMs);

  try {
    throwIfCancelled(options.signal);
    const response = await fetchFn(url, { ...init, signal });
    throwIfCancelled(options.signal);

    if (response.ok) {
      const body = await readResponseJsonWithAbort(
        response,
        signal,
        options.signal,
      );
      return { ok: true, body, headers: response.headers };
    }

    const errorBody = await readResponseJsonWithAbort(
      response,
      signal,
      options.signal,
    );
    const diagnostics = parseMusicProviderDiagnostics(
      response.status,
      errorBody,
      response.headers,
    );
    return {
      ok: false,
      failure: toFinetuneFailure(formatMusicProviderErrorMessage(diagnostics), {
        requestId: diagnostics.requestId,
        httpStatus: diagnostics.status,
      }),
    };
  } catch (error) {
    if (options.signal?.aborted || signal.aborted) {
      return new MusicCancelledError();
    }
    const normalized = normalizeFinetuneError(error, options.apiKey);
    if (normalized instanceof MusicCancelledError) {
      return normalized;
    }
    return { ok: false, failure: normalized };
  } finally {
    dispose();
  }
}

export class MusicFinetuneService {
  constructor(
    private readonly settings: ElevenLabsSettingsService,
    private readonly deps: MusicFinetuneServiceDeps = {},
  ) {}

  withSignal(signal?: AbortSignal): MusicFinetuneService {
    return new MusicFinetuneService(this.settings, { ...this.deps, signal });
  }

  private async resolveApiKey(): Promise<string> {
    return this.settings.resolveApiKey();
  }

  async listFinetunes(
    input: unknown,
  ): Promise<
    MusicFinetuneListPage | MusicFinetuneProviderFailureEnvelope | MusicCancelledError
  > {
    const filter = musicFinetuneListFilterSchema.parse(input);
    let apiKey: string;
    try {
      apiKey = await this.resolveApiKey();
    } catch (error) {
      if (error instanceof MusicNotConfiguredError) {
        throw error;
      }
      throw error;
    }

    const query = buildFinetuneListQuery(filter);
    const result = await fetchFinetuneJson(
      `${ELEVENLABS_MUSIC_FINETUNES_URL}?${query.toString()}`,
      {
        method: "GET",
        headers: {
          "xi-api-key": apiKey,
        },
      },
      {
        apiKey,
        signal: this.deps.signal,
        fetch: this.deps.fetch,
      },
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
    let apiKey: string;
    try {
      apiKey = await this.resolveApiKey();
    } catch (error) {
      if (error instanceof MusicNotConfiguredError) {
        throw error;
      }
      throw error;
    }

    const trimmedId = id.trim();
    const result = await fetchFinetuneJson(
      `${ELEVENLABS_MUSIC_FINETUNES_URL}/${encodeURIComponent(trimmedId)}`,
      {
        method: "GET",
        headers: {
          "xi-api-key": apiKey,
        },
      },
      {
        apiKey,
        signal: this.deps.signal,
        fetch: this.deps.fetch,
      },
    );

    if (result instanceof MusicCancelledError) {
      return result;
    }
    if (!result.ok) {
      return result.failure;
    }

    const finetune = mapProviderFinetune(result.body);
    if (!finetune) {
      return toFinetuneFailure(
        "ElevenLabs returned an invalid sound profile.",
        {
          requestId: extractRequestId(result.body, result.headers),
        },
      );
    }
    return finetune;
  }

  async updateFinetune(
    input: unknown,
  ): Promise<
    MusicFinetune | MusicFinetuneProviderFailureEnvelope | MusicCancelledError
  > {
    const request = musicFinetuneUpdateRequestSchema.parse(input);
    let apiKey: string;
    try {
      apiKey = await this.resolveApiKey();
    } catch (error) {
      if (error instanceof MusicNotConfiguredError) {
        throw error;
      }
      throw error;
    }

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

    const result = await fetchFinetuneJson(
      `${ELEVENLABS_MUSIC_FINETUNES_URL}/${encodeURIComponent(request.id)}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "xi-api-key": apiKey,
        },
        body: JSON.stringify(body),
      },
      {
        apiKey,
        signal: this.deps.signal,
        fetch: this.deps.fetch,
      },
    );

    if (result instanceof MusicCancelledError) {
      return result;
    }
    if (!result.ok) {
      return result.failure;
    }

    const finetune = mapProviderFinetune(result.body);
    if (!finetune) {
      return toFinetuneFailure(
        "ElevenLabs returned an invalid sound profile.",
        {
          requestId: extractRequestId(result.body, result.headers),
        },
      );
    }
    return finetune;
  }

  async deleteFinetune(
    id: string,
  ): Promise<
    { deleted: true } | MusicFinetuneProviderFailureEnvelope | MusicCancelledError
  > {
    let apiKey: string;
    try {
      apiKey = await this.resolveApiKey();
    } catch (error) {
      if (error instanceof MusicNotConfiguredError) {
        throw error;
      }
      throw error;
    }

    const result = await fetchFinetuneJson(
      `${ELEVENLABS_MUSIC_FINETUNES_URL}/${encodeURIComponent(id.trim())}`,
      {
        method: "DELETE",
        headers: {
          "xi-api-key": apiKey,
        },
      },
      {
        apiKey,
        signal: this.deps.signal,
        fetch: this.deps.fetch,
      },
    );

    if (result instanceof MusicCancelledError) {
      return result;
    }
    if (!result.ok) {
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

    let apiKey: string;
    try {
      apiKey = await this.resolveApiKey();
    } catch (error) {
      if (error instanceof MusicNotConfiguredError) {
        throw error;
      }
      throw error;
    }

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
    formData.append("model_id", request.modelId ?? "music_v2");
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

    const { signal, dispose } = createFetchAbortSignal(
      this.deps.signal,
      FINETUNE_CREATE_TIMEOUT_MS,
    );

    try {
      throwIfCancelled(this.deps.signal);
      const fetchFn = this.deps.fetch ?? fetch;
      const response = await fetchFn(ELEVENLABS_MUSIC_FINETUNES_URL, {
        method: "POST",
        headers: {
          "xi-api-key": apiKey,
        },
        body: formData,
        signal,
      });
      throwIfCancelled(this.deps.signal);

      if (!response.ok) {
        const errorBody = await readResponseJsonWithAbort(
          response,
          signal,
          this.deps.signal,
        );
        const diagnostics = parseMusicProviderDiagnostics(
          response.status,
          errorBody,
          response.headers,
        );
        return toFinetuneFailure(
          formatMusicProviderErrorMessage(diagnostics),
          {
            requestId: diagnostics.requestId,
            httpStatus: diagnostics.status,
          },
        );
      }

      const body = await readResponseJsonWithAbort(
        response,
        signal,
        this.deps.signal,
      );
      const finetune = mapProviderFinetune(body);
      if (!finetune) {
        return toFinetuneFailure(
          "ElevenLabs returned an invalid sound profile.",
          {
            requestId: extractRequestId(body, response.headers),
          },
        );
      }
      return finetune;
    } catch (error) {
      if (this.deps.signal?.aborted || signal.aborted) {
        return new MusicCancelledError();
      }
      return normalizeFinetuneError(error, apiKey);
    } finally {
      dispose();
    }
  }
}

export {
  isMusicFinetuneCreateConfirmationRequiredEnvelope,
};
export { isMusicFinetuneProviderFailureEnvelope } from "@composer/desktop/shared/music-finetune-schema";

export type {
  MusicFinetuneCreateRequest,
  MusicFinetuneListFilter,
  MusicFinetuneUpdateRequest,
};
