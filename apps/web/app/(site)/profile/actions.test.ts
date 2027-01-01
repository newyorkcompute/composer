import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { beforeEach, expect, test, vi } from "vitest";

import { currentAccount } from "@/lib/account";
import { NOT_FOUND_TAG } from "@/lib/songs/account-tag";
import { googlePicture } from "@/lib/songs/google-picture";
import { PictureProblem } from "@/lib/songs/pictures";
import { addPicture, ensureProfile, profileOf } from "@/lib/songs/profiles";

import { createProfile } from "./actions";

vi.mock("next/cache", () => ({ updateTag: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/account");
vi.mock("@/lib/songs/google-picture");
vi.mock("@/lib/songs/profiles", async (original) => ({
  ...(await original<typeof import("@/lib/songs/profiles")>()),
  addPicture: vi.fn(),
  ensureProfile: vi.fn(),
  profileOf: vi.fn(),
}));

function named(name?: string, usesGooglePicture = false) {
  const form = new FormData();
  form.set("usesGooglePicture", String(usesGooglePicture));
  if (name !== undefined) form.set("name", name);
  return form;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("SONGS", "on");
  vi.stubEnv("SUPABASE_URL", "https://project.supabase.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "publishable");
  vi.stubEnv("SUPABASE_SECRET_KEY", "secret");
  vi.mocked(redirect).mockImplementation((path) => {
    throw new Error(`Went to ${path}`);
  });
  vi.mocked(currentAccount).mockResolvedValue({ id: "ben", email: "ben@example.com" });
  vi.mocked(profileOf).mockResolvedValue(null);
  vi.mocked(googlePicture).mockResolvedValue(new File(["face"], "google"));
  vi.mocked(ensureProfile).mockResolvedValue({ handle: "ben-k", name: "Ben K", picture: null });
});

test("opens the new page, also if someone tried its address before", async () => {
  await expect(createProfile(undefined, named("  Ben K "))).rejects.toThrow(/^Went to \/ben-k$/);
  expect(ensureProfile).toHaveBeenCalledWith("ben", "Ben K");
  expect(updateTag).toHaveBeenCalledWith(NOT_FOUND_TAG);
  expect(addPicture).not.toHaveBeenCalled();
});

test.each([undefined, "   ", "x".repeat(61)])("makes no public page without a good name, such as %j", async (name) => {
  expect(await createProfile(undefined, named(name))).toBe("Your name needs 1 to 60 characters.");
  expect(ensureProfile).not.toHaveBeenCalled();
});

test("asks people to sign in first", async () => {
  vi.mocked(currentAccount).mockResolvedValue(null);
  await expect(createProfile(undefined, named("Ben K"))).rejects.toThrow("Went to /sign-in?next=%2Fprofile");
  expect(ensureProfile).not.toHaveBeenCalled();
});

test("puts the picture from Google on the page only if they left it chosen", async () => {
  await expect(createProfile(undefined, named("Ben K", true))).rejects.toThrow(/^Went to \/ben-k$/);
  expect(addPicture).toHaveBeenCalledWith("ben", expect.objectContaining({ name: "google" }));
});

test("says on the new page when its picture can’t be used", async () => {
  vi.mocked(addPicture).mockRejectedValue(new PictureProblem("Not this one."));
  await expect(createProfile(undefined, named("Ben K", true))).rejects.toThrow("Went to /ben-k?picture-missing");
});

test("gives no picture to someone who has a page already", async () => {
  vi.mocked(profileOf).mockResolvedValue({ handle: "ben-k", name: "Ben K", picture: null });
  await expect(createProfile(undefined, named("Ben K", true))).rejects.toThrow(/^Went to \/ben-k$/);
  expect(addPicture).not.toHaveBeenCalled();
});
