import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AiPayment } from "@composer/desktop/shared/credits";

import type { AccountChange } from "./composer-account";
import { ComposerCredits } from "./composer-credits";

let email: string | null;
let saved: AiPayment | undefined;
let changeAccount: (change?: AccountChange) => void;
const onChange = vi.fn();
const onRanOut = vi.fn();
const server = vi.fn<typeof fetch>();

const balance = (micros: number, elevenLabs?: boolean, songs?: boolean) =>
  Response.json({
    elevenLabs,
    songs,
    totalMicros: micros,
    trialMicros: 0,
    planMicros: micros,
    topUpMicros: 0,
    planEndsAt: null,
  });

function createCredits(
  serverUrl: string | null = "https://composer.test",
  defaultPayment?: AiPayment,
) {
  return new ComposerCredits({
    account: {
      serverUrl,
      getStatus: async () => ({ isAvailable: serverUrl !== null, email }),
      getAccessToken: async () => "token",
      onChange: (listener) => {
        changeAccount = (change = "account") => listener(change);
        return () => false;
      },
    },
    selection: {
      get: async () => saved,
      set: async (payment) => {
        saved = payment;
      },
    },
    defaultPayment,
    onChange,
    onRanOut,
    fetch: server,
  });
}

beforeEach(() => {
  email = "ana@example.com";
  saved = undefined;
  onChange.mockReset();
  onRanOut.mockReset();
  server.mockReset().mockImplementation(async () => balance(7_429_999));
});

describe("ComposerCredits", () => {
  it("lets a developer's own keys pay until they pick credits", async () => {
    const credits = createCredits(undefined, "keys");
    expect(await credits.getStatus()).toMatchObject({ payment: "keys" });
    expect(await credits.activeClient()).toBeNull();

    await credits.setPayment("credits");
    expect(await credits.activeClient()).not.toBeNull();
  });

  it("pays with credits once someone signs in, until they pick their own keys", async () => {
    const credits = createCredits();
    expect(await credits.getStatus()).toMatchObject({ payment: "credits" });
    expect(await credits.activeClient()).not.toBeNull();

    expect(await credits.setPayment("keys")).toMatchObject({ payment: "keys" });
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

  it("says who pays without waiting for the balance, which follows", async () => {
    let answer!: (response: Response) => void;
    server.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const credits = createCredits();
    expect(await credits.getStatus()).toEqual({ payment: "credits", credits: null });
    expect(onChange).not.toHaveBeenCalled();

    answer(balance(7_429_999));
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith({ payment: "credits", credits: 742 }));
    expect(await credits.getStatus()).toEqual({ payment: "credits", credits: 742 });
  });

  it("doesn't show one account's balance to the next", async () => {
    let answerFirst!: (response: Response) => void;
    server
      .mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)))
      .mockImplementation(async () => balance(50_000));
    const credits = createCredits();
    await credits.getStatus();
    await vi.waitFor(() => expect(server).toHaveBeenCalledOnce());

    email = "ben@example.com";
    changeAccount();
    await vi.waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ payment: "credits", credits: 5 }));
    const announced = onChange.mock.calls.length;
    answerFirst(balance(7_429_999));
    await new Promise((resolve) => setTimeout(resolve));
    expect(onChange).toHaveBeenCalledTimes(announced);
  });

  it("publishes songs for anyone signed in, whoever pays for AI", async () => {
    server.mockImplementation(async () => balance(0, false, true));
    saved = "keys";
    const credits = createCredits();
    await credits.getStatus();
    await vi.waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ payment: "keys", credits: 0, songs: true }));
    expect(await credits.songsClient()).not.toBeNull();

    email = null;
    expect(await credits.songsClient()).toBeNull();
  });

  it("keeps the name on their page through a lost connection, but not for the next account", async () => {
    const named = { ...(await balance(50_000).json()), profileName: "Ana" };
    server.mockImplementation(async () => Response.json(named));
    const credits = createCredits();
    await credits.getStatus();
    await vi.waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ payment: "credits", credits: 5, profileName: "Ana" }));

    server.mockRejectedValue(new TypeError("fetch failed"));
    await credits.getStatus();
    await vi.waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ payment: "credits", credits: null, profileName: "Ana" }));

    changeAccount();
    await vi.waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ payment: "credits", credits: null }));
  });

  it("pays for ElevenLabs only while the server says so, and forgets it with the account", async () => {
    server.mockImplementation(async () => balance(50_000, true));
    const credits = createCredits();
    expect(await credits.elevenLabsClient()).toBeNull();
    const offered = { payment: "credits", credits: 5, elevenLabs: true };
    await credits.getStatus();
    await vi.waitFor(() => expect(onChange).toHaveBeenLastCalledWith(offered));
    expect(await credits.elevenLabsClient()).not.toBeNull();

    // A lost connection says nothing about it.
    server.mockRejectedValueOnce(new TypeError("fetch failed"));
    await credits.getStatus();
    await vi.waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ ...offered, credits: null }));
    expect(await credits.elevenLabsClient()).not.toBeNull();
    // Neither does a new name.
    changeAccount("name");
    expect(await credits.elevenLabsClient()).not.toBeNull();

    await credits.setPayment("keys");
    expect(await credits.elevenLabsClient()).toBeNull();
    await credits.setPayment("credits");
    server.mockImplementation(async () => balance(50_000, false));
    await credits.getStatus();
    await vi.waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ payment: "credits", credits: 5 }));
    expect(await credits.elevenLabsClient()).toBeNull();
  });

  it("still knows who pays when the server can't be reached", async () => {
    server.mockRejectedValue(new TypeError("fetch failed"));
    await createCredits().getStatus();
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith({ payment: "credits", credits: null }));
  });

  it("notices when the credits don't cover a request, but not other refusals", async () => {
    const client = await createCredits().activeClient();
    const refuse = (reason: string) =>
      server.mockImplementation(async () => Response.json({ reason, message: "No." }, { status: 402 }));
    refuse("payment_failed");
    await expect(client!.streamChat({} as never)).rejects.toThrow("No.");
    expect(onRanOut).not.toHaveBeenCalled();
    refuse("no_credits");
    await expect(client!.streamChat({} as never)).rejects.toThrow("No.");
    expect(onRanOut).toHaveBeenCalledOnce();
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
