import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { fakeTables } from "../supabase/fake-tables.test-helpers";
import { deletePictures, savePicture } from "./pictures";
import { addPicture, changeProfile, ensureProfile, handleFrom, profileChangesSchema } from "./profiles";

vi.mock("./pictures");

test.each([
  ["Mara Voss", "mara-voss"],
  ["Zoë & the Keys", "zoe-the-keys"],
  ["  --DJ-- ", "dj"],
  ["宇多田", "artist"],
  ["The Extremely Long Name Orchestra", "the-extremely-long-name"],
])("makes an address from %j", (name, handle) => {
  expect(handleFrom(name)).toBe(handle);
});

test("gives nobody the address of one of our pages", async () => {
  const profiles: Record<string, unknown>[] = [];
  fakeTables({ profiles });
  expect(await ensureProfile("ana", "Ana")).toMatchObject({ handle: "ana" });
  const { handle, name } = await ensureProfile("ben", "Pricing");
  expect(handle).toMatch(/^pricing-\d{4}$/);
  expect(name).toBe("Pricing");
  expect(profiles).toHaveLength(2);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("saves a link only once", () => {
  const form = { name: "Ana", city: "", bio: "", cover: "city", pinnedSong: "", keepsPicture: "true", keepsCoverPicture: "true" };
  const { links } = profileChangesSchema.parse({ ...form, links: "x.com/ana\nhttps://x.com/ana\nana.example" });
  expect(links).toEqual(["https://x.com/ana", "https://ana.example/"]);
});

describe("changing the pictures of a profile", () => {
  let profile: Record<string, unknown>;
  /** The files that exist. */
  let files: Set<string>;

  beforeEach(() => {
    profile = { account_id: "ana", picture: "old.jpg", cover_picture: "old-cover.jpg" };
    files = new Set(["old.jpg", "old-cover.jpg"]);
    fakeTables({
      profiles: [profile, { account_id: "ben", picture: null, cover_picture: null }],
      songs: [{ id: "by-ben", account_id: "ben" }],
    });
    vi.mocked(savePicture).mockImplementation(async (_account, upload) => {
      if (!(upload instanceof File)) throw new Error("Uploads have a name here");
      const { name } = upload;
      files.add(name);
      return name;
    });
    vi.mocked(deletePictures).mockImplementation(async (names) => {
      for (const name of names) files.delete(name);
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const save = (changes: Partial<Parameters<typeof changeProfile>[1]>) =>
    changeProfile("ana", {
      name: "Ana",
      city: "",
      bio: "",
      links: [],
      cover: "city",
      pinnedSong: null,
      keepsPicture: true,
      keepsCoverPicture: true,
      picture: undefined,
      coverPicture: undefined,
      ...changes,
    });
  const shown = () => new Set([profile.picture, profile.cover_picture].filter((file) => file !== null));

  test("keeps both when only the text changes", async () => {
    await save({ city: "Lisbon" });
    expect(profile).toMatchObject({ city: "Lisbon", picture: "old.jpg", cover_picture: "old-cover.jpg" });
    expect(files).toEqual(shown());
  });

  test("deletes the file of a picture that was replaced or removed", async () => {
    await save({ picture: new File(["x"], "new.jpg"), keepsCoverPicture: false });
    expect(profile).toMatchObject({ picture: "new.jpg", cover_picture: null });
    expect(files).toEqual(new Set(["new.jpg"]));
  });

  test("leaves no file behind when two tabs save at once", async () => {
    await Promise.all([
      save({ picture: new File(["x"], "one.jpg") }),
      save({ picture: new File(["x"], "two.jpg") }),
    ]);
    expect(["one.jpg", "two.jpg"]).toContain(profile.picture);
    expect(files).toEqual(shown());
  });

  test("changes nothing when one of two pictures is refused", async () => {
    vi.mocked(savePicture).mockRejectedValueOnce(new Error("refused"));
    const before = { ...profile };
    const uploads = { picture: new File(["x"], "bad.jpg"), coverPicture: new File(["x"], "fine.jpg") };
    await expect(save({ ...uploads, city: "Lisbon" })).rejects.toThrow("refused");
    expect(profile).toEqual(before);
    expect(files).toEqual(new Set(["old.jpg", "old-cover.jpg"]));
  });

  test("adds a first picture and leaves the cover alone", async () => {
    profile.picture = null;
    await addPicture("ana", new File(["x"], "google.jpg"));
    expect(profile).toMatchObject({ picture: "google.jpg", cover_picture: "old-cover.jpg" });
  });

  test("keeps the new picture when the old one can't be deleted", async () => {
    vi.mocked(deletePictures).mockRejectedValueOnce(new Error("storage is down"));
    await expect(addPicture("ana", new File(["x"], "new.jpg"))).rejects.toThrow("storage is down");
    expect(profile.picture).toBe("new.jpg");
    expect(files).toContain("new.jpg");
  });

  test("can't pin someone else's song", async () => {
    await save({ pinnedSong: "by-ben" });
    expect(profile.pinned_song).toBeNull();
  });
});
