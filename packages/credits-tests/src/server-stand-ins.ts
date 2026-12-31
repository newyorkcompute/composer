import { afterEach, beforeEach, vi } from "vitest";

import { TestLedger } from "@/lib/ai/test-server.test-helpers";

import { background, server } from "./server";

/** Everything around the server's own code that needs the internet. The tables are real. */
vi.mock("next/server", () => ({
  after: (work: () => Promise<unknown>) => void background.push(work()),
}));
vi.mock("@/lib/account", () => ({
  // The token is the account's id.
  accountOfRequest: async (request: Request) => {
    const id = request.headers.get("authorization")?.replace("Bearer ", "");
    return id ? { id, email: "ana@example.com" } : null;
  },
}));
vi.mock("@/lib/supabase/clients", () => ({
  callDatabase: (name: string, params: Record<string, unknown>) => server.ledger.call(name, params),
}));

const ledger = await TestLedger.create();

beforeEach(async () => {
  vi.stubEnv("SUPABASE_URL", "https://project.supabase.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "publishable");
  vi.stubEnv("SUPABASE_SECRET_KEY", "secret");
  vi.stubEnv("GEMINI_API_KEY", "google-key");
  vi.stubEnv("AI_GATEWAY_API_KEY", "gateway-key");
  vi.stubEnv("ELEVENLABS_ON_CREDITS", "on");
  vi.stubGlobal("fetch", server.sendOut);
  await server.reset(ledger);
});

afterEach(async () => {
  // Every paid request settles before the next test empties the tables.
  await Promise.allSettled(background.splice(0));
});
