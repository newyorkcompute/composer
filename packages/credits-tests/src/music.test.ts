import { beforeEach, describe, expect, it } from "vitest";

import { MUSIC_PROVIDER_IDS } from "@composer/ai-music/music-provider";
import { MAX_LYRICS_LENGTH } from "@composer/song/music-generation-provenance";

import { MUSIC_JOBS, runMusicJob, SONG_FILE } from "./music-jobs";
import { server } from "./server";
import { TestApp } from "./test-app";

const FILES = {
  wav: "RIFF\0\0\0\0WAVEfmt ",
  aiff: "FORM\0\0\0\0AIFFCOMM",
  mp3: "ID3\0\0\0\0\0\0\0\0\0",
  flac: "fLaC\0\0\0\0\0\0\0\0",
  ogg: "OggS\0\0\0\0\0\0\0\0",
  m4a: "\0\0\0\0ftypM4A ",
};

const CREDIT = 10_000;
const charged = async () => (await server.ledger.requests()).map(({ charged_micros }) => charged_micros / CREDIT);

let app: TestApp;
beforeEach(() => {
  app = new TestApp();
});

it.each(Object.entries(MUSIC_JOBS))("Lyria: %s", async (name, job) => {
  await runMusicJob(app, job);
  expect(await charged()).toEqual([name.includes("part") ? 20 : 10]);
  expect(server.lyriaRequests).toHaveLength(name.includes("part") ? 2 : 1);
});

it("tells Google when the mix of a long song comes as an M4A", async () => {
  const { request } = MUSIC_JOBS["a new part"];
  await runMusicJob(app, { kind: "layer", request: { ...request, mix: Buffer.from(FILES.m4a, "latin1") } });
  expect(JSON.stringify(server.lyriaRequests[0])).toContain("audio/m4a");
});

describe("songs that Google has no version of", () => {
  it.each(Object.entries(FILES))("uploads a %s file", async (_kind, start) => {
    const { providerSongId: _id, ...request } = MUSIC_JOBS["replace a section"].request;
    await runMusicJob(app, { kind: "inpaint", request }, { file: Buffer.from(start, "latin1") });
    expect(await charged()).toEqual([10]);
  });

  it.each(["replace a section", "make it longer at the end"] as const)("uploads one that Google has forgotten: %s", async (name) => {
    server.hasLyriaForgotten = true;
    await runMusicJob(app, MUSIC_JOBS[name]);
    expect(await charged()).toEqual([0, 10]);
  });
});

it.each([300_040, 600_000])("leaves it to Google whether a song of %d ms is too long to change", async (endMs) => {
  const { request } = MUSIC_JOBS["replace a section"];
  const late = { ...request, sourceWindowMs: { startMs: 0, endMs }, replaceRangeMs: { startMs: endMs - 10_000, endMs } };
  await runMusicJob(app, { kind: "inpaint", request: late });
  expect(await charged()).toEqual([10]);
});

it("gets a song whose connection was lost, and pays for it once", async () => {
  app.loseConnectionAfter = 0;
  await runMusicJob(app, MUSIC_JOBS["a song"]);
  expect(server.lyriaRequests).toHaveLength(1);
  expect(await charged()).toEqual([10]);
});

it("makes a new song after Stop", async () => {
  const stop = new AbortController();
  app.loseConnectionAfter = 0;
  const stopped = runMusicJob(app, MUSIC_JOBS["a song"], { signal: stop.signal });
  await expect.poll(() => server.lyriaRequests).toHaveLength(1);
  stop.abort();
  await expect(stopped).rejects.toThrow();
  await expect.poll(() => app.sent.at(-1)!.method).toBe("DELETE");

  await runMusicJob(app, MUSIC_JOBS["a song"]);
  expect(await charged()).toEqual([10, 10]);
});

describe("ElevenLabs", () => {
  beforeEach(() => app.pickMusic("elevenlabs"));

  it.each(["a song", "a sung song", "the shortest song"] as const)("writes %s", async (name) => {
    await runMusicJob(app, MUSIC_JOBS[name]);
    expect(await server.ledger.requests()).toMatchObject([{ model: "music_v2_5", status: "done" }]);
  });

  it("leaves everything but new songs to Lyria", async () => {
    await runMusicJob(app, MUSIC_JOBS["a new part"]);
    expect(await server.ledger.requests()).toMatchObject([{ model: "lyria-4", status: "done" }]);
  });
});

it("offers every service that has a song to offer, but ACE Music, Mureka and a ChatGPT plan only once connected", async () => {
  await app.pickMusic("lyria");
  const { configuredProviderIds } = await app.music.getStatus();
  expect(MUSIC_PROVIDER_IDS.filter((id) => !configuredProviderIds.includes(id))).toEqual(["acemusic", "mureka", "codex"]);
});

it("takes the longest texts that the app takes", async () => {
  const { request } = MUSIC_JOBS["a song"];
  await runMusicJob(app, { kind: "generate", request: { ...request, prompt: "a".repeat(2_000), lyrics: "la ".repeat(MAX_LYRICS_LENGTH / 3) } });
  expect(await charged()).toEqual([10]);
});

describe("dictation", () => {
  it("turns speech into text, with every name that the app sends", async () => {
    const names = Array.from({ length: 80 }, (_, index) => `Track ${index} <b>\n“é”`);
    expect(await app.dictation.transcribe({ wav: SONG_FILE, names })).toBe("Mute the lead.");
    expect(await app.dictation.transcribe({ wav: SONG_FILE, names: [] })).toBe("Mute the lead.");
  });
});
