import { describe, expect, it, vi } from "vitest";

import { MusicCancelledError } from "@composer/ai-music/errors";
import {
  createMusicFinetuneCreateConfirmationRequiredEnvelope,
  mapProviderFinetune,
} from "@composer/desktop/shared/music-finetune-schema";
import { MusicFinetuneService } from "./music-finetune-service";

const REQUEST_ID = "00000000-0000-4000-8000-000000000001";
const FINETUNES_URL = "https://api.elevenlabs.io/v1/music/finetunes";

function completedProfile(overrides: Record<string, unknown> = {}) {
  return {
    id: "ft_123",
    name: "Indie Guitar Bed",
    primary_genre: "indie rock",
    tags: ["warm"],
    status: "completed",
    training_progress: 1,
    visibility: "private",
    created_by: "self",
    ...overrides,
  };
}

describe("MusicFinetuneService", () => {
  it("lists finetunes with query params and maps response", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
      String(input).startsWith(FINETUNES_URL)
        ? new Response(
            JSON.stringify({
              finetunes: [completedProfile()],
              has_more: false,
            }),
            { status: 200 },
          )
        : new Response(null, { status: 404 }),
    );

    const settings = {
      resolveApiKey: vi.fn(async () => "test-key"),
    };
    const service = new MusicFinetuneService(settings as never, {
      fetch: fetchMock as typeof fetch,
    });

    const page = await service.listFinetunes({
      pageSize: 10,
      sort: "name",
      sortDirection: "asc",
      createdBy: "self",
    });

    expect(fetchMock).toHaveBeenCalledWith(
      `${FINETUNES_URL}?page_size=10&sort=name&sort_direction=asc&created_by=self`,
      expect.objectContaining({
        method: "GET",
        headers: { "xi-api-key": "test-key" },
      }),
    );
    expect(page).toEqual({
      finetunes: [mapProviderFinetune(completedProfile())],
      hasMore: false,
    });
  });

  it("returns confirmation required without uploading when confirmations are false", async () => {
    const settings = {
      resolveApiKey: vi.fn(async () => "test-key"),
    };
    const service = new MusicFinetuneService(settings as never);
    const outcome = await service.createFinetune(
      {
        requestId: REQUEST_ID,
        name: "Valid Name",
        primaryGenre: "ambient",
        confirmOwnership: false,
        confirmTrainingCost: false,
      },
      [],
    );

    expect(outcome).toEqual(
      createMusicFinetuneCreateConfirmationRequiredEnvelope(),
    );
  });

  it("uploads multipart create payload with training files", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify(completedProfile({ status: "pending" })), {
        status: 200,
      }),
    );
    const settings = {
      resolveApiKey: vi.fn(async () => "test-key"),
    };
    const service = new MusicFinetuneService(settings as never, {
      fetch: fetchMock as typeof fetch,
    });

    const outcome = await service.createFinetune(
      {
        requestId: REQUEST_ID,
        name: "Valid Name",
        primaryGenre: "ambient",
        tags: ["warm"],
        visibility: "workspace",
        confirmOwnership: true,
        confirmTrainingCost: true,
      },
      [
        {
          fileName: "take.mp3",
          bytes: new Uint8Array([0xff, 0xfb, 0x90, 0x00, 0x00]),
          signature: "mp3",
          mimeType: "audio/mpeg",
        },
      ],
    );

    expect(fetchMock).toHaveBeenCalledOnce();
    const [, init] = fetchMock.mock.calls[0] as unknown as [
      RequestInfo | URL,
      RequestInit | undefined,
    ];
    expect(init?.method).toBe("POST");
    expect(init?.body).toBeInstanceOf(FormData);
    const formData = init?.body as FormData;
    expect(formData.get("model_id")).toBe("music_v2_5");
    expect(outcome).toMatchObject({ id: "ft_123", status: "pending" });
  });

  it("patches primary genre updates to the provider", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify(completedProfile({ primary_genre: "shoegaze" })), {
        status: 200,
      }),
    );
    const settings = {
      resolveApiKey: vi.fn(async () => "test-key"),
    };
    const service = new MusicFinetuneService(settings as never, {
      fetch: fetchMock as typeof fetch,
    });

    const outcome = await service.updateFinetune({
      id: "ft_123",
      primaryGenre: "shoegaze",
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [, init] = fetchMock.mock.calls[0] as unknown as [
      RequestInfo | URL,
      RequestInit | undefined,
    ];
    expect(JSON.parse(String(init?.body))).toEqual({
      primary_genre: "shoegaze",
    });
    expect(outcome).toMatchObject({ primaryGenre: "shoegaze" });
  });

  it("supports request-scoped cancellation", async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      controller.abort();
      expect(init?.signal?.aborted).toBe(true);
      throw new DOMException("Aborted", "AbortError");
    });
    const settings = {
      resolveApiKey: vi.fn(async () => "test-key"),
    };
    const service = new MusicFinetuneService(settings as never, {
      fetch: fetchMock,
      signal: controller.signal,
    });

    const outcome = await service.getFinetune("ft_123");
    expect(outcome).toBeInstanceOf(MusicCancelledError);
  });

  it("returns a timeout failure when fetch stalls until the deadline", async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn(
        (_input: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              reject(new DOMException("Aborted", "AbortError"));
            });
          }),
      );
      const settings = {
        resolveApiKey: vi.fn(async () => "test-key"),
      };
      const service = new MusicFinetuneService(settings as never, {
        fetch: fetchMock as typeof fetch,
      });

      const promise = service.getFinetune("ft_123");
      const assertion = expect(promise).resolves.toMatchObject({
        kind: "music-finetune-provider-failure",
        message: "ElevenLabs sound profile request timed out.",
      });
      await vi.advanceTimersByTimeAsync(60_000);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns a timeout failure when response body parsing stalls until the deadline", async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn(async () =>
        new Response(
          new ReadableStream({
            pull() {
              return new Promise(() => {});
            },
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
      );
      const settings = {
        resolveApiKey: vi.fn(async () => "test-key"),
      };
      const service = new MusicFinetuneService(settings as never, {
        fetch: fetchMock as typeof fetch,
      });

      const promise = service.getFinetune("ft_123");
      const assertion = expect(promise).resolves.toMatchObject({
        kind: "music-finetune-provider-failure",
        message: "ElevenLabs sound profile request timed out.",
      });
      await vi.advanceTimersByTimeAsync(60_000);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

  it("prefers external cancellation over timeout while response body parsing stalls", async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn(async () =>
      new Response(
        new ReadableStream({
          pull() {
            return new Promise(() => {});
          },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      ),
    );
    const settings = {
      resolveApiKey: vi.fn(async () => "test-key"),
    };
    const service = new MusicFinetuneService(settings as never, {
      fetch: fetchMock as typeof fetch,
      signal: controller.signal,
    });

    const promise = service.getFinetune("ft_123");
    controller.abort();
    await expect(promise).resolves.toBeInstanceOf(MusicCancelledError);
  });

  it("accepts the empty answer to a delete", async () => {
    const service = new MusicFinetuneService({ resolveApiKey: async () => "test-key" } as never, {
      fetch: async () => new Response(null, { status: 204 }),
    });
    await expect(service.deleteFinetune("ft_123")).resolves.toEqual({ deleted: true });
  });

  it("never shows the API key when a request fails", async () => {
    const service = new MusicFinetuneService({ resolveApiKey: async () => "test-key" } as never, {
      fetch: async () => {
        throw new TypeError("Invalid header value: test-key");
      },
    });
    await expect(service.getFinetune("ft_123")).resolves.toMatchObject({
      message: "ElevenLabs sound profile request failed.",
    });
  });

  it("treats delete 404 as idempotent success", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 404 }));
    const settings = {
      resolveApiKey: vi.fn(async () => "test-key"),
    };
    const service = new MusicFinetuneService(settings as never, {
      fetch: fetchMock as typeof fetch,
    });

    await expect(service.deleteFinetune("ft_missing")).resolves.toEqual({
      deleted: true,
    });
  });

  it("returns an invalid profile failure when the provider body cannot be mapped", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ unexpected: true }), { status: 200 }),
    );
    const settings = {
      resolveApiKey: vi.fn(async () => "test-key"),
    };
    const service = new MusicFinetuneService(settings as never, {
      fetch: fetchMock as typeof fetch,
    });

    const outcome = await service.getFinetune("ft_bad");
    expect(outcome).toMatchObject({
      kind: "music-finetune-provider-failure",
      message: "ElevenLabs returned an invalid sound profile.",
    });
  });

  it("returns validation failures without uploading training files", async () => {
    const fetchMock = vi.fn();
    const settings = {
      resolveApiKey: vi.fn(async () => "test-key"),
    };
    const service = new MusicFinetuneService(settings as never, {
      fetch: fetchMock as typeof fetch,
    });

    const outcome = await service.createFinetune(
      {
        requestId: REQUEST_ID,
        name: "Valid Name",
        primaryGenre: "ambient",
        confirmOwnership: true,
        confirmTrainingCost: true,
      },
      [],
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({
      kind: "music-finetune-provider-failure",
    });
  });

  it("returns forbidden failures from delete without treating them as success", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ detail: "Forbidden" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const settings = {
      resolveApiKey: vi.fn(async () => "test-key"),
    };
    const service = new MusicFinetuneService(settings as never, {
      fetch: fetchMock as typeof fetch,
    });

    await expect(service.deleteFinetune("ft_forbidden")).resolves.toMatchObject({
      kind: "music-finetune-provider-failure",
      httpStatus: 403,
    });
  });
});
