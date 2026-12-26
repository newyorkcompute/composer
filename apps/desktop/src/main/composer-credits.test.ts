import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AiPayment } from "@composer/desktop/shared/credits";

import { ComposerCredits } from "./composer-credits";

let email: string | null;
let saved: AiPayment | undefined;
let changeAccount: () => void;
const onChange = vi.fn();
const server = vi.fn<typeof fetch>();

const balance = (micros: number) =>
  Response.json({
    totalMicros: micros,
    trialMicros: 0,
    planMicros: micros,
    topUpMicros: 0,
    planEndsAt: null,
  });

function createCredits(serverUrl: string | null = "https://composer.test") {
  return new ComposerCredits({
    account: {
      serverUrl,
      getStatus: async () => ({ isAvailable: serverUrl !== null, email }),
      getAccessToken: async () => "token",
      onChange: (listener) => {
        changeAccount = listener;
        return () => false;
      },
    },
    selection: {
      get: async () => saved,
      set: async (payment) => {
        saved = payment;
      },
    },
    onChange,
    fetch: server,
  });
}

beforeEach(() => {
  email = "ana@example.com";
  saved = undefined;
  onChange.mockReset();
  server.mockReset().mockImplementation(async () => balance(7_429_999));
});

describe("ComposerCredits", () => {
  it("pays with credits once someone signs in, until they pick their own keys", async () => {
    const credits = createCredits();
    expect(await credits.getStatus()).toEqual({ payment: "credits", credits: 742 });
    expect(await credits.activeClient()).not.toBeNull();

    expect(await credits.setPayment("keys")).toEqual({ payment: "keys", credits: 742 });
    expect(await credits.activeClient()).toBeNull();
  });

  it.each([
    ["nobody is signed in", "https://composer.test", null],
    ["the build has no server", null, "ana@example.com"],
  ])("stays out of the way when %s", async (_when, serverUrl, signedInAs) => {
    email = signedInAs;
    const credits = createCredits(serverUrl);
    expect(await credits.getStatus()).toBeNull();
    expect(await credits.activeClient()).toBeNull();
    expect(server).not.toHaveBeenCalled();
  });

  it("still knows who pays when the server can't be reached", async () => {
    server.mockRejectedValue(new TypeError("fetch failed"));
    expect(await createCredits().getStatus()).toEqual({ payment: "credits", credits: null });
  });

  it("tells the window when someone signs in, and when a request was paid", async () => {
    const credits = createCredits();
    changeAccount();
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith({ payment: "credits", credits: 742 }));

    server
      .mockImplementationOnce(async () => new Response("data: [DONE]\n\n"))
      .mockImplementation(async () => balance(7_000_000));
    const client = await credits.activeClient();
    const answer = await client!.streamChat({} as never);
    for await (const _chunk of answer);
    await vi.waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ payment: "credits", credits: 700 }));
  });
});
