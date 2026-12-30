// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UIMessage, UIMessageChunk } from "ai";

import { buildCompactProjectContext } from "@/lib/agent/context";
import type { AgentChunkEnvelope } from "@composer/desktop/shared/agent-chat";
import { DEMO_PROJECT } from "@composer/song/demo";
import { AgentService } from "./agent-service";
import type { StoredChatModelChoice } from "./chat-model-selection-store";
import { ChatProviderService } from "./chat-provider-service";
import { ChatGptPlan } from "./chatgpt-plan";
import { startFakeChatGpt } from "./fake-chatgpt-server.test-helpers";

let fake: Awaited<ReturnType<typeof startFakeChatGpt>>;
let file: string | null;
let canSave: boolean;
let plan: ChatGptPlan;

const open = (openInBrowser = async (url: string) => void (await fetch(url)), isAvailable = true) =>
  new ChatGptPlan({
    isAvailable,
    store: {
      get: async () => file,
      set: async (text) => {
        if (!canSave) throw new Error("The disk is full.");
        file = text;
      },
    },
    openInBrowser,
    serverUrl: fake.url,
  });

beforeEach(async () => {
  file = null;
  canSave = true;
  fake = await startFakeChatGpt();
  plan = open();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fake.stop();
});

describe("signing in", () => {
  it("registers this computer, and is still signed in after a restart", async () => {
    expect(await plan.signIn()).toEqual({ isAvailable: true, email: "ana@example.com", previousEmail: null });
    expect(fake.state.authorizations[0]).toMatchObject({
      client_id: "dynamic_agent_client",
      agent_name_hint: "Composer",
      resource: "https://api.openai.com/v1",
      code_challenge_method: "S256",
      ext_agent_host_id: expect.stringMatching(/^urn:uuid:/),
    });
    expect(file).not.toContain("access-");
    expect((await open().getStatus()).email).toBe("ana@example.com");
  });

  it("offers the account's models, with the usual one first", async () => {
    expect(await plan.getModels()).toBeNull();
    await plan.signIn();
    expect((await plan.getModels())!.map(({ name }) => name)).toEqual(["GPT-6.2 Sol", "GPT-7 New"]);
  });

  it("uses the same computer and account the next time, or another account if asked", async () => {
    await plan.signIn();
    await plan.signOut();
    expect(await plan.getStatus()).toEqual({ isAvailable: true, email: null, previousEmail: "ana@example.com" });
    await plan.signIn();
    await plan.signOut();
    await plan.signIn({ asSomeoneElse: true });
    const [first, again, other] = fake.state.authorizations;
    expect(again).toMatchObject({ client_id: "oaiapp_1", login_hint: "ana@example.com" });
    expect(again).not.toHaveProperty("agent_name_hint");
    expect(other).toMatchObject({ client_id: "dynamic_agent_client" });
    expect(new Set([first, again, other].map((asked) => asked!.ext_agent_host_id)).size).toBe(1);
  });

  it("stays signed out when they decline, or don't let Composer use the plan", async () => {
    fake.state.declines = true;
    await expect(plan.signIn()).rejects.toThrow("did not sign you in");
    fake.state.declines = false;
    fake.state.scope = "openid email offline_access";
    await expect(plan.signIn()).rejects.toThrow("Plus or Pro");
    expect(fake.state.revoked).toEqual(["refresh-1"]);
    expect((await plan.getStatus()).email).toBeNull();
  });

  it("refuses a sign-in that was meant for another app", async () => {
    fake.state.audience = "another-app";
    await expect(plan.signIn()).rejects.toThrow("not for Composer");
    expect((await plan.getStatus()).email).toBeNull();
  });

  it("can be cancelled, and ignores answers it did not ask for", async () => {
    plan = open(async (url) => {
      const redirect = new URL(url).searchParams.get("redirect_uri")!;
      expect((await fetch(`${redirect}?code=stolen&state=wrong`)).status).toBe(404);
      plan.cancelSignIn();
    });
    await expect(plan.signIn()).rejects.toThrow("cancelled");
  });
});

describe("staying signed in", () => {
  const listModels = async () => (await plan.openSession())!.fetch(`${plan.apiUrl}/models`);

  it("does not send a request of one account with the sign-in of another", async () => {
    await plan.signIn();
    const session = (await plan.openSession())!;
    await plan.signOut();
    fake.state.subject = "user-2";
    await plan.signIn({ asSomeoneElse: true });
    await expect(session.fetch(`${plan.apiUrl}/models`)).rejects.toThrow("Sign in again");
    expect((await plan.openSession())!.accountTag).not.toBe(session.accountTag);
  });

  it("ends the sign-in at ChatGPT even if the file can't be changed", async () => {
    await plan.signIn();
    canSave = false;
    await expect(plan.signOut()).rejects.toThrow("disk is full");
    expect(fake.state.revoked).toEqual(["refresh-1"]);
  });

  it("renews once for requests that come together", async () => {
    await plan.signIn();
    plan = open();
    const answers = await Promise.all([listModels(), listModels()]);
    expect(answers.map(({ status }) => status)).toEqual([200, 200]);
    expect(fake.state.renewals).toBe(1);
  });

  it("renews a token that OpenAI ended early", async () => {
    await plan.signIn();
    fake.state.accessToken = "ended";
    expect((await listModels()).status).toBe(200);
  });

  it("signs out once ChatGPT says that the sign-in is over, but not when it can't be reached", async () => {
    await plan.signIn();
    plan = open();
    const { refreshToken } = fake.state;
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(listModels()).rejects.toThrow("fetch failed");
    expect((await plan.getStatus()).email).toBe("ana@example.com");

    fake.state.refreshToken = `not ${refreshToken}`;
    await expect(listModels()).rejects.toThrow("Sign in again in Settings");
    expect((await plan.getStatus()).email).toBeNull();
  });

  it("ends the sign-in at ChatGPT too, and says so if it can't", async () => {
    await plan.signIn();
    await plan.signOut();
    expect(fake.state.revoked).toEqual(["refresh-1"]);
    await plan.signIn();
    fake.state.revokeStatus = 500;
    await expect(plan.signOut()).rejects.toThrow("signed out here");
    expect((await plan.getStatus()).email).toBeNull();
    expect(file).not.toContain("refresh-");
  });
});

describe("chat on a plan", () => {
  const onSpend = vi.fn();
  let chosen: StoredChatModelChoice | undefined;

  async function ask(earlier: UIMessage[] = []) {
    const none = { getStatus: async () => ({ configured: false }), resolveApiKey: async () => "" };
    const chatProvider = new ChatProviderService({
      openAi: none as never,
      gemini: none as never,
      anthropic: none as never,
      chatGpt: plan,
      selection: {
        get: async () => chosen,
        set: async (next) => void (chosen = next),
      },
    });
    const sent: AgentChunkEnvelope[] = [];
    await new AgentService({ chatProvider, onSpend }).stream(
      {
        requestId: "r",
        chatId: "c",
        messages: [...earlier, { id: "u", role: "user", parts: [{ type: "text", text: "Hi" }] }],
        context: buildCompactProjectContext(DEMO_PROJECT),
      },
      { send: (envelope) => sent.push(envelope) },
    );
    return sent;
  }

  it("sends only what a plan takes, and counts no cost", async () => {
    await plan.signIn();
    const sent = await ask();
    const chunks = sent.flatMap((envelope) => (envelope.type === "chunk" ? [envelope.chunk] : []));
    expect(chunks).toContainEqual(expect.objectContaining({ delta: "Hello from your plan." }));

    const [request] = fake.state.chats;
    expect(request).toMatchObject({ model: "gpt-6.2-sol", store: false, stream: true });
    for (const refused of ["max_output_tokens", "temperature", "top_p", "truncation", "metadata"]) {
      expect(request).not.toHaveProperty(refused);
    }
    expect(JSON.stringify(request!.input)).not.toContain('"role":"system"');
    expect(onSpend).not.toHaveBeenCalled();
  });

  it("sends back its own thinking, but not that of an API key, which OpenAI would refuse", async () => {
    await plan.signIn();
    const chunks = (await ask()).flatMap((envelope) =>
      envelope.type === "chunk" ? [envelope.chunk] : [],
    );
    const notes = chunks.flatMap((chunk: UIMessageChunk) =>
      "providerMetadata" in chunk && chunk.providerMetadata ? [chunk.providerMetadata] : [],
    );
    expect(notes.length).toBeGreaterThan(0);
    expect(notes.every((note) => !("openai" in note))).toBe(true);

    const thought = (id: string, name: string): UIMessage => ({
      id,
      role: "assistant",
      parts: [
        {
          type: "reasoning",
          text: "",
          providerMetadata: { [name]: { itemId: `rs_${id}`, reasoningEncryptedContent: `for ${id}` } },
        },
        { type: "text", text: "Done." },
      ],
    });
    const [planName] = Object.keys(notes[0]!);
    await ask([thought("the key", "openai"), thought("the plan", planName!)]);
    const input = JSON.stringify(fake.state.chats.at(-1)!.input);
    expect(input).toContain("for the plan");
    expect(input).not.toContain("for the key");
  });

  it("says when the plan is used up, without asking again", async () => {
    await plan.signIn();
    fake.state.chatError = { status: 429, code: "subscription_sharing_usage_limit_exceeded" };
    expect((await ask()).at(-1)).toMatchObject({
      type: "error",
      message: expect.stringContaining("has reached its limit"),
    });
    expect(fake.state.chats).toHaveLength(1);
  });

  it("uses nothing in a build that doesn't offer it, not even a sign-in that was saved", async () => {
    await plan.signIn();
    const openInBrowser = vi.fn();
    const without = open(openInBrowser, false);
    expect(await without.getStatus()).toEqual({ isAvailable: false, email: null, previousEmail: null });
    expect(await without.getModels()).toBeNull();
    expect(await without.openSession()).toBeNull();
    await expect(without.signIn()).rejects.toThrow("can’t use a ChatGPT plan");
    expect(openInBrowser).not.toHaveBeenCalled();
  });
});
