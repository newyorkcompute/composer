import { cacheTag } from "next/cache";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { fakeTables } from "../supabase/fake-tables.test-helpers";
import { publicProfile, publicSong } from "./public-pages";

vi.mock("next/cache");

const person = (name: string) => ({ handle: name.toLowerCase(), name, picture: null });
const song = (id: string, changes: Record<string, unknown> = {}) => ({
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
  published_at: "2027-01-01T00:00:00+00:00",
  hidden_at: null,
  song_likes: [{ count: 0 }],
  song_comments: [{ count: 0 }],
  profiles: person("Ana"),
  ...changes,
});
const comment = (digit: number, author: string, postedAt: string | null) => ({
  id: `00000000-0000-4000-8000-00000000000${digit}`,
  song_id: "listed",
  account_id: author.toLowerCase(),
  at_seconds: 1,
  text: `From ${author}`,
  posted_at: postedAt,
  created_at: `2027-01-01T00:00:0${digit}+00:00`,
  profiles: person(author),
});

beforeEach(() => {
  fakeTables({
    profiles: [
      {
        ...person("Ana"),
        account_id: "ana",
        city: "",
        bio: "",
        links: [],
        cover: "city",
        cover_picture: null,
        pinned_song: null,
      },
    ],
    songs: [
      song("listed"),
      song("only-with-link", { is_listed: false }),
      song("taken-down", { hidden_at: "2027-01-02T00:00:00+00:00" }),
    ],
    song_comments: [comment(1, "Ben", "2027-01-01T00:00:01+00:00"), comment(2, "Cleo", null)],
    follows: [
      { follower_id: "ben", followed_id: "ana" },
      { follower_id: "cleo", followed_id: "ana" },
      { follower_id: "ana", followed_id: "ben" },
    ],
  });
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("keeps only what everyone may see of a profile, and renews it with the account", async () => {
  const page = await publicProfile("ana");
  expect(page?.songs.map(({ id }) => id)).toEqual(["listed"]);
  expect(page?.counts).toEqual({ followers: 2, following: 1 });
  expect(cacheTag).toHaveBeenCalledExactlyOnceWith("accounts", "account:ana");
});

it("keeps only posted comments of a song, and renews it with the artist and who commented", async () => {
  const page = await publicSong("listed");
  expect(page?.comments.map(({ text }) => text)).toEqual(["From Ben"]);
  expect(page?.followers).toBe(2);
  expect(cacheTag).toHaveBeenCalledExactlyOnceWith("accounts", "account:ana", "account:ben");
});

it("has no page for an unknown person or a song that was taken down", async () => {
  expect(await publicProfile("nobody")).toBeNull();
  expect(await publicSong("taken-down")).toBeNull();
  expect(vi.mocked(cacheTag).mock.calls).toEqual([["account-not-found"], ["account-not-found"]]);
});
