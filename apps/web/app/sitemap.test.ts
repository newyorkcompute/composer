import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { allPosts } from "@/lib/posts";

import sitemap from "./sitemap";

vi.mock("next/cache", () => ({ cacheLife: () => {} }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/posts");

beforeEach(() => {
  vi.mocked(allPosts).mockReturnValue([]);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function turnSongsOn() {
  vi.stubEnv("SONGS", "on");
  vi.stubEnv("SUPABASE_URL", "https://project.supabase.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "publishable");
  vi.stubEnv("SUPABASE_SECRET_KEY", "secret");
}

const addresses = async () => (await sitemap()).map(({ url }) => url);

test("has only the fixed pages before there are posts or songs", async () => {
  expect(await addresses()).toEqual([
    "https://heycomposer.com",
    "https://heycomposer.com/pricing",
    "https://heycomposer.com/terms",
    "https://heycomposer.com/privacy",
  ]);
});

test("has each post with its date, and the blog with the newest", async () => {
  const about = { description: "d", picture: "editor", pictureText: "p", text: "t" };
  vi.mocked(allPosts).mockReturnValue([
    { ...about, slug: "second", title: "Second", date: "2027-01-06" },
    { ...about, slug: "first", title: "First", date: "2027-01-05" },
  ]);
  expect((await sitemap()).slice(4)).toEqual([
    { url: "https://heycomposer.com/blog", lastModified: "2027-01-06" },
    { url: "https://heycomposer.com/blog/second", lastModified: "2027-01-06" },
    { url: "https://heycomposer.com/blog/first", lastModified: "2027-01-05" },
  ]);
});

test("has public songs, and each artist once", async () => {
  turnSongsOn();
  vi.stubGlobal("fetch", async (address: URL | string) => {
    const { searchParams } = new URL(address);
    // Songs for people with the link, unfinished ones and those taken down stay out.
    expect(searchParams.get("is_listed")).toBe("eq.true");
    expect(searchParams.get("published_at")).toBe("not.is.null");
    expect(searchParams.get("hidden_at")).toBe("is.null");
    return Response.json([
      { id: "bbbbbbbbbbb", published_at: "2027-01-02T00:00:00+00:00", profiles: { handle: "sid" } },
      { id: "aaaaaaaaaaa", published_at: "2027-01-01T00:00:00+00:00", profiles: { handle: "sid" } },
    ]);
  });
  expect((await sitemap()).slice(4)).toEqual([
    { url: "https://heycomposer.com/people/sid" },
    { url: "https://heycomposer.com/songs/bbbbbbbbbbb", lastModified: "2027-01-02T00:00:00+00:00" },
    { url: "https://heycomposer.com/songs/aaaaaaaaaaa", lastModified: "2027-01-01T00:00:00+00:00" },
  ]);
});

test("fails when the database doesn't answer, so that search engines keep the list they have", async () => {
  turnSongsOn();
  vi.stubGlobal("fetch", async () => Response.json({ message: "down" }, { status: 400 }));
  await expect(sitemap()).rejects.toMatchObject({ message: "down" });
});
