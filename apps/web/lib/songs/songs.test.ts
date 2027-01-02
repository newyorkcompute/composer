import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeTables } from "../supabase/fake-tables.test-helpers";
import { deletePictures, saveSongCover } from "./pictures";
import { changeCover, deleteSong, moreByArtist, songById, songsFromFollowed, songsOf, startSong } from "./songs";

vi.mock("./pictures", () => ({
  deletePictures: vi.fn(),
  saveSongCover: vi.fn(),
  pictureAddress: (file: string) => `https://files.test/${file}`,
}));

const song = (id: string, day: number, changes: Record<string, unknown> = {}) => ({
  id,
  account_id: "ana",
  title: id,
  description: "",
  lyrics: "",
  genre: "",
  cover: "rain-check",
  cover_picture: null,
  cover_color: null,
  seconds: 120,
  loudness: [0.5],
  ai_companies: [],
  is_listed: true,
  published_at: `2027-01-0${day}T00:00:00+00:00`,
  hidden_at: null,
  song_likes: [{ count: 0 }],
  song_comments: [{ count: 0 }],
  profiles: { handle: "ana", name: "Ana", picture: null, follows: [{ follower_id: "fan" }] },
  ...changes,
});

beforeEach(() => {
  fakeTables({
    songs: [
      song("older", 1),
      song("newer", 2),
      song("unlisted", 3, { is_listed: false }),
      song("taken-down", 4, { hidden_at: "2027-01-05T00:00:00+00:00" }),
      song("unfinished", 5, { published_at: null }),
      song("by-ben", 6, {
        account_id: "ben",
        profiles: { handle: "ben", name: "Ben", picture: null, follows: [{ follower_id: "someone" }] },
      }),
    ],
    song_likes: [{ song_id: "older", account_id: "fan" }],
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const ids = (songs: { id: string }[]) => songs.map(({ id }) => id);
const ANA = { accountId: "ana", pinnedSong: null };

it.each(["older", "unlisted"])("opens the %s song for anyone with its link", async (id) => {
  expect(await songById(id)).toMatchObject({ id });
});

it.each(["taken-down", "unfinished", "unknown"])("has no page for a song that is %s", async (id) => {
  expect(await songById(id)).toBeNull();
});

it.each([undefined, "fan"])("shows only public songs on an artist's page to others (%s)", async (viewer) => {
  expect(ids(await songsOf(ANA, viewer))).toEqual(["newer", "older"]);
});

it("also shows artists their unlisted songs, but none that was taken down", async () => {
  expect(ids(await songsOf(ANA, "ana"))).toEqual(["unlisted", "newer", "older"]);
});

it("puts the pinned song first, unless the viewer may not find it", async () => {
  expect(ids(await songsOf({ ...ANA, pinnedSong: "older" }, undefined))).toEqual(["older", "newer"]);
  expect(ids(await songsOf({ ...ANA, pinnedSong: "unlisted" }, undefined))).toEqual(["newer", "older"]);
});

it("offers only public songs as more by the artist", async () => {
  const older = await songById("older");
  expect(ids(await moreByArtist(older!))).toEqual(["newer"]);
});

it("gives followers the public songs of the people they follow, with their own likes", async () => {
  const songs = await songsFromFollowed("fan");
  expect(songs.map(({ id, isLiked }) => [id, isLiked])).toEqual([
    ["newer", false],
    ["older", true],
  ]);
});

describe("a cover of their own", () => {
  // eslint-disable-next-line no-restricted-syntax -- as saved with a song
  const COLOR = "#2b4e7a";
  let row: Record<string, unknown>;
  /** The files that exist. */
  let files: Set<string>;
  const picture = (name: string) => new File(["x"], name);

  beforeEach(() => {
    row = song("mine", 1, { cover_picture: "old.jpg", cover_color: COLOR });
    files = new Set(["old.jpg"]);
    fakeTables({ songs: [row] });
    vi.mocked(saveSongCover).mockImplementation(async (_account, upload) => {
      const name = upload instanceof File ? upload.name : "published.jpg";
      files.add(name);
      return { cover_picture: name, cover_color: COLOR };
    });
    vi.mocked(deletePictures).mockImplementation(async (names) => {
      for (const name of names) files.delete(name);
    });
  });

  it("shows by its address", async () => {
    expect(await songById("mine")).toMatchObject({ cover_picture: "https://files.test/old.jpg", cover_color: COLOR });
  });

  it("gives way to one of ours, and its file goes", async () => {
    await changeCover("ana", "mine", "easy-now");
    expect(row).toMatchObject({ cover: "easy-now", cover_picture: null, cover_color: null });
    expect(files).toEqual(new Set());
  });

  it("leaves no file behind when two tabs save at once", async () => {
    await Promise.all([
      changeCover("ana", "mine", picture("one.jpg")),
      changeCover("ana", "mine", picture("two.jpg")),
    ]);
    expect(files).toEqual(new Set([row.cover_picture]));
    expect(row.cover).toBe("rain-check");
  });

  it("stays as it was when the new picture is refused, or the song is gone", async () => {
    vi.mocked(saveSongCover).mockRejectedValueOnce(new Error("refused"));
    await expect(changeCover("ana", "mine", picture("bad.jpg"))).rejects.toThrow("refused");
    await expect(changeCover("ana", "gone", picture("late.jpg"))).rejects.toThrow("deleted");
    expect(row.cover_picture).toBe("old.jpg");
    expect(files).toEqual(new Set(["old.jpg"]));
  });

  it("keeps the new file when the change was saved but the answer got lost", async () => {
    const answer = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, request?: RequestInit) => {
      const response = await answer(input, request);
      return request?.method === "PATCH" ? Response.json({ message: "lost" }, { status: 500 }) : response;
    });
    await expect(changeCover("ana", "mine", picture("new.jpg"))).rejects.toMatchObject({ message: "lost" });
    expect(row.cover_picture).toBe("new.jpg");
    expect(files).toContain("new.jpg");
  });

  it("leaves no file behind when another tab changes it while the song is being deleted", async () => {
    const answer = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, request?: RequestInit) => {
      if (!String(input).includes("/storage/")) return answer(input, request);
      await changeCover("ana", "mine", picture("new.jpg"));
      return Response.json([]);
    });
    await deleteSong("mine");
    expect(await songById("mine")).toBeNull();
    expect(files).toEqual(new Set());
  });

  it("leaves no file behind when they have published too much today", async () => {
    const answer = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, request?: RequestInit) =>
      String(input).includes("/rpc/start_song") ? Response.json(false) : answer(input, request),
    );
    const details = {
      artistName: "Ana",
      title: "Mine",
      description: "",
      lyrics: "",
      genre: "",
      cover: "rain-check",
      coverPicture: "/9j/",
      seconds: 60,
      loudness: [1],
      aiCompanies: [],
      isListed: true,
      hasRights: true,
    } as const;
    expect(await startSong("ana", { ...details, loudness: [1], aiCompanies: [] })).toBeNull();
    expect(saveSongCover).toHaveBeenCalledOnce();
    expect(files).toEqual(new Set(["old.jpg"]));
  });
});
