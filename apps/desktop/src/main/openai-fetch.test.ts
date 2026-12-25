import { describe, expect, it, vi } from "vitest";

import {
  createOpenAiSdkFetch,
  OpenAiRedirectRejectedError,
} from "./openai-fetch";

function redirectResponse(status: number, location = "https://evil.example/steal") {
  return {
    ok: false,
    status,
    headers: new Headers({ Location: location }),
    body: { cancel: vi.fn().mockResolvedValue(undefined) },
  } as unknown as Response;
}

describe("createOpenAiSdkFetch", () => {
  it("passes through successful responses", async () => {
    const underlying = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      body: { cancel: vi.fn() },
    });
    const fetchImpl = createOpenAiSdkFetch(underlying);

    const response = await fetchImpl("https://api.openai.com/v1/models", {
      headers: { Authorization: "Bearer sk-test" },
    });

    expect(response.status).toBe(200);
    expect(underlying).toHaveBeenCalledWith(
      "https://api.openai.com/v1/models",
      expect.objectContaining({
        redirect: "manual",
        headers: { Authorization: "Bearer sk-test" },
      }),
    );
  });

  it.each([301, 302, 307])(
    "rejects HTTP %i redirects with a fixed safe error",
    async (status) => {
      const underlying = vi
        .fn()
        .mockResolvedValue(redirectResponse(status, "https://evil.example/v1"));
      const fetchImpl = createOpenAiSdkFetch(underlying);

      const error: unknown = await fetchImpl("https://api.openai.com/v1/models", {
        headers: { Authorization: "Bearer sk-secret" },
      }).catch((reason: unknown) => reason);

      expect(error).toBeInstanceOf(OpenAiRedirectRejectedError);
      expect(String(error)).not.toMatch(/evil\.example|sk-secret/);
      expect(underlying).toHaveBeenCalledOnce();
    },
  );

  it("preserves caller signals and propagates abort failures", async () => {
    const controller = new AbortController();
    controller.abort();
    const underlying = vi.fn().mockRejectedValue(
      Object.assign(new Error("The operation was aborted."), {
        name: "AbortError",
      }),
    );
    const fetchImpl = createOpenAiSdkFetch(underlying);

    await expect(
      fetchImpl("https://api.openai.com/v1/models", {
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });

    expect(underlying).toHaveBeenCalledWith(
      "https://api.openai.com/v1/models",
      expect.objectContaining({
        redirect: "manual",
        signal: controller.signal,
      }),
    );
  });

  it("preserves request bodies for non-redirect calls", async () => {
    const underlying = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      body: { cancel: vi.fn() },
    });
    const fetchImpl = createOpenAiSdkFetch(underlying);
    const body = JSON.stringify({ model: "gpt-5.4-mini" });

    await fetchImpl("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      body,
      headers: { "Content-Type": "application/json" },
    });

    expect(underlying).toHaveBeenCalledWith(
      "https://api.openai.com/v1/chat/completions",
      expect.objectContaining({
        method: "POST",
        body,
        redirect: "manual",
      }),
    );
  });
});
