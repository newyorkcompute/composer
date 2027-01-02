import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { CHAT_MODELS, CREDIT_CHAT_PROVIDER_IDS } from "@composer/assistant/chat-models";
import { version } from "../../../apps/desktop/package.json";

import { MUSIC_JOBS, runMusicJob, SONG_FILE } from "./music-jobs";
import { server, SERVER_URL } from "./server";
import { TestApp } from "./test-app";

/**
 * What each released app sends to our server, which has to go on accepting it. The app and the server can
 * change together without any other test noticing that older apps are left behind.
 */
const FOLDER = new URL("released/", import.meta.url);
const RECORD_COMMAND = "RECORD_APP_REQUESTS=1 npx vitest run --config packages/credits-tests/vitest.config.ts released";

type Field = { name: string; text: string } | { name: string; audioType: string };
interface SavedRequest {
  path: string;
  json?: unknown;
  form?: Field[];
}
interface Recording {
  /** The audio of every upload, in base64, as that version wrote it. */
  audio: string;
  requests: SavedRequest[];
}

async function save(request: Request): Promise<SavedRequest> {
  const path = new URL(request.url).pathname;
  if (request.headers.get("content-type")?.includes("json")) return { path, json: await request.json() };
  const form = [...(await request.formData())].map(([name, value]): Field =>
    typeof value === "string" ? { name, text: value } : { name, audioType: value.type },
  );
  return { path, form };
}

function load({ path, json, form }: SavedRequest, audio: string): Request {
  const init = { method: "POST", headers: new Headers({ authorization: `Bearer ${server.account}` }) };
  if (!form) {
    init.headers.set("content-type", "application/json");
    return new Request(SERVER_URL + path, { ...init, body: JSON.stringify(json) });
  }
  const body = new FormData();
  for (const field of form) {
    if ("text" in field) body.set(field.name, field.text);
    else body.set(field.name, new Blob([Buffer.from(audio, "base64")], { type: field.audioType }));
  }
  return new Request(SERVER_URL + path, { ...init, body });
}

/** Uses everything that credits pay for, and returns what the app sent. */
async function useEverything(): Promise<SavedRequest[]> {
  const app = new TestApp({
    getProjectOverview: () => ({ ok: true, tracks: ["Keys"] }),
    setTempo: () => {
      throw new Error("The tempo is locked.");
    },
  });
  const step = {
    thinking: "First look, then change.",
    text: "Let me look.",
    calls: [
      { name: "getProjectOverview", input: {} },
      { name: "setTempo", input: { tempo: 107 } },
      { name: "trimClip", input: { clipId: "clip-1" } },
    ],
  };
  // One chat, so that each company also gets the answers of those before it.
  for (const providerId of CREDIT_CHAT_PROVIDER_IDS) {
    await app.pickModel({ providerId, modelId: CHAT_MODELS[providerId][0]!.id, effort: "high" });
    server.gateway.replies = [step, { thinking: "All done.", text: "Your song is ready." }];
    await app.ask("Make it faster", [{ type: "file", mediaType: "image/webp", url: "data:image/webp;base64,9f3K" }]);
  }
  await app.dictation.transcribe({ wav: SONG_FILE, names: ["Keys", "Lead “2”"] });
  for (const job of Object.values(MUSIC_JOBS)) await runMusicJob(app, job);
  const { providerSongId: _id, ...unknownSong } = MUSIC_JOBS["replace a section"].request;
  await runMusicJob(app, { kind: "inpaint", request: unknownSong });
  await app.pickMusic("elevenlabs");
  await runMusicJob(app, MUSIC_JOBS["a sung song"]);
  return Promise.all(app.sent.filter(({ method }) => method === "POST").map(save));
}

if (process.env.RECORD_APP_REQUESTS) {
  it(`records what Composer ${version} sends`, async () => {
    const recording: Recording = { requests: await useEverything(), audio: Buffer.from(SONG_FILE).toString("base64") };
    mkdirSync(FOLDER, { recursive: true });
    writeFileSync(new URL(`${version}.json`, FOLDER), `${JSON.stringify(recording)}\n`);
  });
} else {
  const files = readdirSync(FOLDER);

  it("knows what this version sends", () => {
    expect(files, `Run ${RECORD_COMMAND} and commit the new file.`).toContain(`${version}.json`);
  });

  describe.each(files)("%s", (file) => {
    const { requests, audio } = JSON.parse(readFileSync(new URL(file, FOLDER), "utf8")) as Recording;

    it.each(requests.map((request, index) => ({ index, request, path: request.path })))("$index: $path", async ({ request }) => {
      server.gateway.replies = [{ text: "Fine." }];
      const response = await server.answer(load(request, audio));
      const reply = await response.text();
      expect(response.status, reply).toBe(200);
      expect(reply).not.toMatch(/"type":"error"|"outcome":"failed"/);
      expect(server.gateway.refusals).toEqual([]);
      expect(await server.ledger.requests()).toMatchObject([{ status: "done" }]);
    });
  });
}
