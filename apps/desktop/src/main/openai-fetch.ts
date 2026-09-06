export class OpenAiRedirectRejectedError extends Error {
  constructor() {
    super("OpenAI rejected an HTTP redirect.");
    this.name = "OpenAiRedirectRejectedError";
  }
}

export type OpenAiUnderlyingFetch = typeof fetch;

export function createOpenAiSdkFetch(
  underlyingFetch: OpenAiUnderlyingFetch = fetch,
): OpenAiUnderlyingFetch {
  return async (input, init) => {
    const response = await underlyingFetch(input, {
      ...init,
      redirect: "manual",
    });

    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => undefined);
      throw new OpenAiRedirectRejectedError();
    }

    return response;
  };
}
