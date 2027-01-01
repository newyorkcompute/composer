import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { fakeTables } from "../supabase/fake-tables.test-helpers";
import { moreByArtist, songById, songsFromFollowed, songsOf } from "./songs";

const song = (id: string, day: number, changes: Record<string, unknown> = {}) => ({
  id,
  account_id: "ana",
  title: id,
  description: "",
  lyrics: "",
  genre: "",
  cover: "rain-check",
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
