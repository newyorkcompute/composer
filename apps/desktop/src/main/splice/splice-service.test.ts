// @vitest-environment node
import http from "node:http";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type FakeToolAnswer,
  SPLICE_SEARCH_ANSWER,
  startFakeSplice,
} from "./fake-splice-server.test-helpers";
import { SpliceCredentialStore } from "./splice-oauth";
import { SpliceService } from "./splice-service";

const LOOP = {
  id: "acceda74-af55-443a-ae22-5b56172fca3e",
  name: "TRKTRN_Drum_Loop_90_Dusty_Top.wav",
};
const WAV = Buffer.concat([Buffer.from("RIFF\0\0\0\0WAVE"), Buffer.alloc(32)]);

function memoryStore() {
  let saved: string | null = null;
  return {
    get: async () => saved,
    set: async (value: string) => {
      saved = value;
    },
    remove: async () => {
      saved = null;
    },
  };
}

describe("SpliceService", () => {
  let splice: Awaited<ReturnType<typeof startFakeSplice>>;
  let answer: (tool: string) => FakeToolAnswer;
  const store = memoryStore();
  // The browser follows Splice's redirect back to Composer.
  const openInBrowser = vi.fn(async (url: string) => {
    await fetch(url);
  });
  const createService = () =>
    new SpliceService({
      credentials: new SpliceCredentialStore(store),
      openInBrowser,
      serverUrl: splice.url,
    });

  beforeEach(async () => {
    answer = () => ({ text: SPLICE_SEARCH_ANSWER });
    splice = await startFakeSplice((tool) => answer(tool));
    await store.remove();
    openInBrowser.mockClear();
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await splice.stop();
  });

  it("signs in through the browser, stays signed in after a restart, and signs out", async () => {
    const service = createService();
    expect(await service.getStatus()).toEqual({ connected: false });
    expect(await service.connect()).toEqual({ connected: true });

    const restarted = createService();
    expect(await restarted.getStatus()).toEqual({ connected: true });
    expect((await restarted.search({ query: "drums", page: 1 })).sounds).toHaveLength(2);

    await restarted.disconnect();
    expect(await store.get()).toBeNull();
  });

  it("keeps waiting when something else on this computer calls with a broken address", async () => {
    const service = createService();
    openInBrowser.mockImplementationOnce(async (url) => {
      const { port } = new URL(new URL(url).searchParams.get("redirect_uri")!);
      const status = await new Promise((resolve, reject) => {
        http
          .get({ host: "127.0.0.1", port, path: "//" }, (answer) => resolve(answer.resume().statusCode))
          .on("error", reject);
      });
      expect(status).toBe(404);
      await fetch(url);
    });
    expect(await service.connect()).toEqual({ connected: true });
  });

  it("says so in plain words when Splice refuses the sign-in", async () => {
    openInBrowser.mockImplementationOnce(async (url) => {
      await fetch(url);
      // Splice then no longer accepts this sign-in's proof.
      const other = new URL(url);
      other.searchParams.set("code_challenge", "other");
      await fetch(other, { redirect: "manual" });
    });
    await expect(createService().connect()).rejects.toThrow("Splice did not sign you in.");
  });

  it("stops waiting for the browser when the person cancels", async () => {
    const service = createService();
    openInBrowser.mockImplementationOnce(async () => service.cancelConnect());
    await expect(service.connect()).rejects.toThrow("cancelled");
    expect(await service.getStatus()).toEqual({ connected: false });
  });

  it("searches with the person's filters", async () => {
    const service = createService();
    await service.connect();
    const result = await service.search({ query: "dusty drums", kind: "one-shot", page: 2 });

    expect(splice.state.calls).toEqual([
      { tool: "describe_a_sound", input: { query: "dusty drums", type: "oneshot", page: 2 } },
    ]);
    expect(result).toEqual({
      total: 50902,
      hasMore: true,
      sounds: [
        { ...LOOP, kind: "loop", pack: "Traktrain", bpm: 90, key: null, durationSeconds: 10.7, page: expect.stringContaining("/f4ac75b3") },
        {
          id: "1468de56-1017-408b-933b-60ea5b024f3e",
          name: "KSHMR_Punchy_Kick_08__D#_.wav",
          kind: "one-shot",
          pack: "Dharma Studio",
          bpm: null,
          key: "D#",
          durationSeconds: 0.5,
          page: expect.stringContaining("/39d355ef"),
        },
      ],
    });
  });

  it("downloads a sound from the address Splice gives", async () => {
    const service = createService();
    await service.connect();
    answer = () => ({ text: "**File:** loop.wav\n**URL:** https://files.example.com/a?sig=1&b=2\n" });
    const realFetch = fetch;
    const download = vi.fn(async (_init?: RequestInit) => new Response(WAV));
    vi.stubGlobal("fetch", (input: string | URL | Request, init?: RequestInit) =>
      String(input).startsWith("https://files.") ? download(init) : realFetch(input, init),
    );

    const file = await service.download(LOOP);
    expect(file).toEqual({ name: LOOP.name, data: new Uint8Array(WAV) });
    expect(download).toHaveBeenCalledWith(expect.objectContaining({ redirect: "error" }));
    expect(splice.state.calls.at(-1)).toEqual({
      tool: "download_asset",
      input: { asset_uuid: LOOP.id },
    });
  });

  it("stops a download that grows past the import limit", async () => {
    const service = createService();
    await service.connect();
    answer = () => ({ text: "**URL:** https://files.example.com/endless" });
    const realFetch = fetch;
    const megabytes = vi.fn((controller: ReadableStreamDefaultController<Uint8Array>) =>
      controller.enqueue(new Uint8Array(1024 * 1024)),
    );
    vi.stubGlobal("fetch", (input: string | URL | Request, init?: RequestInit) =>
      String(input).startsWith("https://files.")
        ? Promise.resolve(new Response(new ReadableStream({ pull: megabytes })))
        : realFetch(input, init),
    );

    await expect(service.download(LOOP)).rejects.toThrow("64 MB per-file import limit");
    expect(megabytes.mock.calls.length).toBeLessThan(70);
  });

  it("passes on why Splice refused a download", async () => {
    const service = createService();
    await service.connect();
    answer = () => ({
      text: "Download blocked: **100 downloads** a day reached. Tell the user to wait.",
      isError: true,
    });
    await expect(service.download(LOOP)).rejects.toThrow(/100 downloads a day reached\.$/);
    // Copied from a real answer.
    const text =
      "Download blocked: the Sounds 100 plan is no longer active. Offer the user a Splice plan to start again: https://splice.com/plans";
    for (const isError of [true, false]) {
      answer = () => ({ text, isError });
      expect(await service.download(LOOP)).toEqual({ needsPlan: true });
    }
  });

  it("renews an expired sign-in, and signs out when Splice refuses to", async () => {
    const service = createService();
    await service.connect();
    splice.state.accessToken = "token-2";
    expect((await service.search({ query: "drums", page: 1 })).sounds).toHaveLength(2);
    expect(openInBrowser).toHaveBeenCalledTimes(1);

    splice.state.accessToken = "token-3";
    splice.state.refreshToken = "revoked";
    await expect(service.search({ query: "drums", page: 1 })).rejects.toThrow("Connect again");
    expect(await service.getStatus()).toEqual({ connected: false });
    expect(openInBrowser).toHaveBeenCalledTimes(1);
  });
});
