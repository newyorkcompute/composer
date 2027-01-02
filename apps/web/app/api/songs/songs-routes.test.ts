import { revalidateTag } from "next/cache";
import { beforeEach, expect, test, vi } from "vitest";
import type { PublishSongRequest } from "@composer/cloud/songs-contract";

import { PictureProblem } from "@/lib/songs/pictures";
import { ensureProfile } from "@/lib/songs/profiles";
import { audioLink, finishSong, songById, startSong, type Song } from "@/lib/songs/songs";

import { GET as getAudio } from "./[id]/audio/route";
import { POST as finish } from "./[id]/route";
import { POST as start } from "./route";

vi.mock("@/lib/account", () => ({
  accountOfRequest: async (request: Request) =>
    request.headers.has("authorization") ? { id: "mara", email: "mara@example.com" } : null,
}));
vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));
vi.mock("@/lib/songs/pictures", () => ({ PictureProblem: class extends Error {} }));
vi.mock("@/lib/songs/profiles");
vi.mock("@/lib/songs/songs");

const SONG: PublishSongRequest = {
  artistName: "Mara Voss",
  title: "Easy Now",
  description: "",
  lyrics: "",
  genre: "House",
  cover: "easy-now",
  seconds: 75,
  loudness: [10, 80, 20],
  aiCompanies: ["google"],
  isListed: true,
  hasRights: true,
};
const params = { params: Promise.resolve({ id: "abc" }) };
const ask = (body: unknown = SONG, headers: HeadersInit = { authorization: "Bearer token" }) =>
  new Request("https://composer.test/api/songs", { method: "POST", headers, body: JSON.stringify(body) });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("SONGS", "on");
  vi.stubEnv("SONG_PUBLISHERS", "everyone");
  vi.stubEnv("SUPABASE_URL", "https://project.supabase.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "publishable");
  vi.stubEnv("SUPABASE_SECRET_KEY", "secret");
});

test("tells the app where to send the song", async () => {
  const upload = { id: "abc", uploadUrl: "https://project.supabase.test/upload" };
  vi.mocked(startSong).mockResolvedValue(upload);
  const response = await start(ask());
  expect(response.status).toBe(201);
  expect(await response.json()).toEqual(upload);
  expect(ensureProfile).toHaveBeenCalledWith("mara", "Mara Voss");
});

test("takes no songs until they are switched on", async () => {
  vi.stubEnv("SONGS", "");
  expect((await start(ask())).status).toBe(404);
  expect((await finish(ask(), params)).status).toBe(404);
  expect((await getAudio(ask(), params)).status).toBe(404);
});

test.each([
  ["theirs is not on the list", "ines,tom", 403],
  ["there is no list", "", 403],
  ["theirs is on the list", "ines,mara", 201],
])("takes songs by account: %s", async (_, publishers, status) => {
  vi.stubEnv("SONG_PUBLISHERS", publishers);
  vi.mocked(startSong).mockResolvedValue({ id: "abc", uploadUrl: "https://project.supabase.test/upload" });
  expect((await start(ask())).status).toBe(status);
  vi.mocked(finishSong).mockResolvedValue(true);
  expect((await finish(ask(), params)).status).toBe(status === 201 ? 200 : status);
});

test.each([
  ["someone who is signed out", ask(SONG, {}), 401],
  ["a song without the right to publish it", ask({ ...SONG, hasRights: false }), 400],
  ["a song made with ElevenLabs", ask({ ...SONG, aiCompanies: ["google", "elevenlabs"] }), 422],
])("refuses %s", async (_, request, status) => {
  expect((await start(request)).status).toBe(status);
  expect(startSong).not.toHaveBeenCalled();
});

test("refuses more songs than a day allows", async () => {
  vi.mocked(startSong).mockResolvedValue(null);
  expect((await start(ask())).status).toBe(429);
});

test("tells the app why their own cover can't be used", async () => {
  vi.mocked(startSong).mockRejectedValue(new PictureProblem("Not that one."));
  const response = await start(ask({ ...SONG, coverPicture: "/9j/" }));
  expect(response.status).toBe(422);
  expect(await response.json()).toEqual({ reason: "bad_cover", message: "Not that one." });
});

test("publishes a song once its file is there", async () => {
  vi.mocked(finishSong).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  expect((await finish(ask(), params)).status).toBe(409);
  expect(revalidateTag).not.toHaveBeenCalled();
  expect(await (await finish(ask(), params)).json()).toEqual({ url: "https://composer.test/songs/abc" });
  expect(vi.mocked(revalidateTag).mock.calls).toEqual([
    ["account:mara", { expire: 0 }],
    ["account-not-found", { expire: 0 }],
  ]);
});

test("plays only songs that are on the site", async () => {
  vi.mocked(songById).mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "abc" } as Song);
  vi.mocked(audioLink).mockResolvedValue("https://project.supabase.test/file");
  expect((await getAudio(ask(), params)).status).toBe(404);
  const response = await getAudio(ask(), params);
  expect(response.headers.get("location")).toBe("https://project.supabase.test/file");
});
