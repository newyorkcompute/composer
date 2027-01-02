import { updateTag } from "next/cache";
import { beforeEach, expect, test, vi } from "vitest";

import { emailOwner } from "@/lib/email-owner";
import { addComment, isPosted, postComment } from "@/lib/songs/comments";
import { PictureProblem } from "@/lib/songs/pictures";
import { ensureProfile, profileOf } from "@/lib/songs/profiles";
import { changeCover, deleteSong, songById, type Song } from "@/lib/songs/songs";
import { callDatabase } from "@/lib/supabase/clients";

import { allowComment, likeSong, removeSong, report, saveCover, writeComment } from "./actions";

const COMMENT_ID = "5b0c3c0e-6f0e-4c55-9d1c-0d2f6f3f7a11";
const SONG: Song = {
  id: "abc",
  account_id: "mara",
  title: "Easy Now",
  genre: "",
  description: "",
  lyrics: "",
  cover: "easy-now",
  cover_picture: null,
  cover_color: null,
  seconds: 61,
  loudness: [50, 100],
  ai_companies: [],
  is_listed: true,
  published_at: "2027-01-01T02:59:00Z",
  song_likes: 0,
  profiles: { handle: "mara-voss", name: "Mara Voss", picture: null },
};

let viewer: { id: string; email: string } | null;
vi.mock("next/cache", () => ({ updateTag: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-real-ip": "203.0.113.7" }) }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect to ${to}`);
  },
}));
vi.mock("@/lib/account", () => ({ currentAccount: async () => viewer }));
vi.mock("@/lib/email-owner");
vi.mock("@/lib/songs/comments");
vi.mock("@/lib/songs/pictures", () => ({ PictureProblem: class extends Error {} }));
vi.mock("@/lib/songs/profiles");
vi.mock("@/lib/songs/songs");
vi.mock("@/lib/supabase/clients");

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}
const comment = (fields: Record<string, string>) => writeComment("abc", { status: "idle" }, form(fields));
const send = (fields: Record<string, string>) => report("abc", { status: "idle" }, form(fields));

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubEnv("SONGS", "on");
  vi.stubEnv("SUPABASE_URL", "https://project.supabase.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "publishable");
  vi.stubEnv("SUPABASE_SECRET_KEY", "secret");
  vi.mocked(songById).mockResolvedValue(SONG);
  viewer = { id: "teo", email: "teo@example.com" };
});

test("asks people to sign in before they like a song", async () => {
  viewer = null;
  await expect(likeSong("abc", true)).rejects.toThrow("redirect to /sign-in?next=%2Fsongs%2Fabc");
});

test("a first comment needs a name", async () => {
  vi.mocked(profileOf).mockResolvedValue(null);
  vi.mocked(addComment).mockResolvedValue("posted");
  expect(await comment({ text: "That bass!", seconds: "31" })).toMatchObject({ status: "error" });
  expect(await comment({ text: "That bass!", seconds: "31", name: "Teo" })).toEqual({ status: "posted" });
  expect(ensureProfile).toHaveBeenCalledWith("teo", "Teo");
  expect(addComment).toHaveBeenCalledWith("teo", SONG, { text: "That bass!", seconds: 31 });
});

test("says when someone comments too much", async () => {
  vi.mocked(profileOf).mockResolvedValue({ handle: "teo", name: "Teo", picture: null });
  vi.mocked(addComment).mockResolvedValue(null);
  expect(await comment({ text: "Again", seconds: "1" })).toMatchObject({ status: "error" });
});

test("only the song's owner lets a waiting comment through, or deletes the song", async () => {
  await expect(allowComment("abc", COMMENT_ID)).rejects.toThrow("owner");
  await expect(removeSong("abc")).rejects.toThrow("owner");
  expect(postComment).not.toHaveBeenCalled();
  expect(deleteSong).not.toHaveBeenCalled();

  viewer = { id: "mara", email: "mara@example.com" };
  await allowComment("abc", COMMENT_ID);
  expect(postComment).toHaveBeenCalledWith("abc", COMMENT_ID);
  await expect(removeSong("abc")).rejects.toThrow("redirect to /mara-voss");
});

const picture = new File(["x"], "songCover.jpg", { type: "image/jpeg" });
function change(cover: string | File) {
  const data = new FormData();
  data.set("cover", cover);
  return saveCover("abc", { status: "idle" }, data);
}

test("only the song's owner changes its cover", async () => {
  await expect(change("rain-check")).rejects.toThrow("owner");
  expect(changeCover).not.toHaveBeenCalled();

  viewer = { id: "mara", email: "mara@example.com" };
  expect(await change("rain-check")).toEqual({ status: "saved" });
  expect(await change(picture)).toEqual({ status: "saved" });
  expect(vi.mocked(changeCover).mock.calls).toEqual([
    ["mara", "abc", "rain-check"],
    ["mara", "abc", expect.any(File)],
  ]);
  expect(updateTag).toHaveBeenCalledWith("account:mara");
});

test("says why a cover can't be used, and takes none that isn't ours or a picture", async () => {
  viewer = { id: "mara", email: "mara@example.com" };
  expect(await change("no-such-cover")).toMatchObject({ status: "error" });
  expect(await change(new File([], "empty.jpg"))).toMatchObject({ status: "error" });
  expect(changeCover).not.toHaveBeenCalled();
  vi.mocked(changeCover).mockRejectedValue(new PictureProblem("Not that one."));
  expect(await change(picture)).toEqual({ status: "error", message: "Not that one." });
});

test("takes a report from someone without an account", async () => {
  viewer = null;
  vi.mocked(callDatabase).mockResolvedValue(true);
  expect(await send({ reason: "copyright", details: "My song", email: "" })).toEqual({ status: "sent" });
  expect(callDatabase).toHaveBeenCalledWith(
    "report_song",
    expect.objectContaining({ p_song: "abc", p_comment: null, p_reason: "copyright", p_details: "My song", p_email: null }),
  );
  expect(emailOwner).toHaveBeenCalledExactlyOnceWith("A song on Composer was reported", expect.stringContaining("Song: abc"));
});

test("refuses a report that is incomplete, wrong or one too many", async () => {
  expect(await send({ reason: "toString" })).toMatchObject({ status: "error" });
  expect(await send({ reason: "spam", email: "teo@" })).toMatchObject({ status: "error" });
  expect(await send({ reason: "spam", comment: "not an id" })).toMatchObject({ status: "error" });
  expect(isPosted).not.toHaveBeenCalled();
  vi.mocked(isPosted).mockResolvedValue(false);
  expect(await send({ reason: "spam", comment: COMMENT_ID })).toMatchObject({ message: "That comment is gone." });
  expect(callDatabase).not.toHaveBeenCalled();
  vi.mocked(callDatabase).mockResolvedValue(false);
  expect(await send({ reason: "spam" })).toMatchObject({ status: "error" });
});

test("renews the pages of the song's artist after a change", async () => {
  await likeSong("abc", true);
  await allowComment("abc", COMMENT_ID).catch(() => {});
  expect(vi.mocked(updateTag).mock.calls).toEqual([["account:mara"]]);

  viewer = { id: "mara", email: "mara@example.com" };
  await allowComment("abc", COMMENT_ID);
  await expect(removeSong("abc")).rejects.toThrow("redirect to /mara-voss");
  expect(vi.mocked(updateTag).mock.calls).toEqual([["account:mara"], ["account:mara"], ["account:mara"]]);
});
