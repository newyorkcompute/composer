import "server-only";
import { randomInt } from "node:crypto";
import { profileNameSchema } from "@composer/cloud/songs-contract";
import { z } from "zod";

import { serverClient } from "../supabase/clients";
import { isHandle, RESERVED_HANDLES } from "./handles";
import { webAddress } from "./links";
import { deletePictures, pictureAddress, savePicture } from "./pictures";
import { MAX_LINKS, PROFILE_COVERS, PROFILE_TEXT_LIMITS } from "./profile-settings";

/** The name of a file, as an address that anyone can open. */
export const pictureSchema = z
  .string()
  .nullable()
  .transform((file) => file && pictureAddress(file));

/** Someone beside a song, a comment or in a list. */
export const personSchema = z.object({ handle: z.string(), name: z.string(), picture: pictureSchema });
export type Person = z.infer<typeof personSchema>;
export const PERSON_COLUMNS = "handle, name, picture";

const profileSchema = personSchema
  .extend({
    account_id: z.string(),
    bio: z.string(),
    city: z.string(),
    links: z.array(z.string()),
    cover: z.enum(PROFILE_COVERS).catch(PROFILE_COVERS[0]),
    cover_picture: pictureSchema,
    pinned_song: z.string().nullable(),
  })
  .transform(({ account_id: accountId, cover_picture: coverPicture, pinned_song: pinnedSong, ...profile }) => ({
    ...profile,
    accountId,
    coverPicture,
    pinnedSong,
  }));
/** Everything on someone's page except their songs and followers. */
export type Profile = z.infer<typeof profileSchema>;

/** What Postgres answers when a handle is taken, or the account has a profile already. */
const ALREADY_THERE = "23505";

export async function profileOf(accountId: string): Promise<Person | null> {
  const { data, error } = await serverClient()
    .from("profiles")
    .select(PERSON_COLUMNS)
    .eq("account_id", accountId)
    .maybeSingle();
  if (error) throw error;
  return data && personSchema.parse(data);
}

export async function profileAt(handle: string): Promise<Profile | null> {
  // Most of what is asked for at the top of the site and isn't there, such as "wp-login.php", can't be anyone.
  if (!isHandle(handle)) return null;
  const { data, error } = await serverClient()
    .from("profiles")
    .select(`account_id, ${PERSON_COLUMNS}, bio, city, links, cover, cover_picture, pinned_song`)
    .eq("handle", handle)
    .maybeSingle();
  if (error) throw error;
  return data && profileSchema.parse(data);
}

/** "Zoë & the Keys" becomes "zoe-the-keys". Names in other scripts have nothing left, and become "artist". */
export function handleFrom(name: string): string {
  const letters = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  const handle = letters.replace(/[^a-z0-9]+/g, "-").slice(0, 24).replace(/^-|-$/g, "");
  return handle || "artist";
}

/** Their profile, made from `name` if they have none yet. */
export async function ensureProfile(accountId: string, name: string): Promise<Person> {
  const wanted = handleFrom(name);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const existing = await profileOf(accountId);
    if (existing) return existing;
    const handle = attempt === 0 && !RESERVED_HANDLES.has(wanted) ? wanted : `${wanted}-${randomInt(1000, 10_000)}`;
    const { error } = await serverClient().from("profiles").insert({ account_id: accountId, handle, name });
    if (!error) return { handle, name, picture: null };
    if (error.code !== ALREADY_THERE) throw error;
  }
  throw new Error("No free handle was found");
}

const linksSchema = z
  .string()
  .transform((text) => text.split(/\s+/).filter(Boolean))
  .pipe(z.array(z.string().transform((typed, context) => webAddress(typed) ?? (context.addIssue("No web address"), z.NEVER))).max(MAX_LINKS))
  // The page shows each one once.
  .transform((links) => [...new Set(links)]);

const uploadSchema = z
  .instanceof(File)
  .optional()
  .transform((file) => (file?.size ? file : undefined));

const newPictureShape = { picture: uploadSchema, usesGooglePicture: z.stringbool().default(false) };
/** The picture someone chose: an upload, or the one from their Google account. */
export const newPictureSchema = z.object(newPictureShape);

export const profileChangesSchema = z.object({
  name: profileNameSchema,
  city: z.string().trim().max(PROFILE_TEXT_LIMITS.city),
  bio: z.string().trim().max(PROFILE_TEXT_LIMITS.bio),
  links: linksSchema,
  cover: z.enum(PROFILE_COVERS),
  pinnedSong: z.string().transform((id) => id || null),
  /** What to show in each place: what is there now, a new upload, or none. */
  keepsPicture: z.stringbool(),
  keepsCoverPicture: z.stringbool(),
  ...newPictureShape,
  coverPicture: uploadSchema,
});

const filesSchema = z.object({ picture: z.string().nullable(), cover_picture: z.string().nullable() });
type PictureFiles = z.infer<typeof filesSchema>;

async function pictureFilesOf(accountId: string) {
  const { data, error } = await serverClient()
    .from("profiles")
    .select("picture, cover_picture")
    .eq("account_id", accountId)
    .maybeSingle();
  if (error) throw error;
  return data && filesSchema.parse(data);
}

/** Saves all changes, or none if a picture can't be used, which throws a `PictureProblem`. */
export async function changeProfile(
  accountId: string,
  { pinnedSong, keepsPicture, keepsCoverPicture, picture, coverPicture, ...texts }: Omit<z.infer<typeof profileChangesSchema>, "usesGooglePicture">,
): Promise<void> {
  if (!(await pictureFilesOf(accountId))) return;
  const uploads = await Promise.allSettled([
    picture && savePicture(accountId, picture, "picture"),
    coverPicture && savePicture(accountId, coverPicture, "cover"),
  ]);
  const [newPicture, newCoverPicture] = uploads.map((upload) =>
    upload.status === "fulfilled" ? upload.value : undefined,
  );
  let before: PictureFiles;
  let after: PictureFiles;
  try {
    for (const upload of uploads) if (upload.status === "rejected") throw upload.reason;
    const changes = { ...texts, pinned_song: await ownSong(accountId, pinnedSong) };
    [before, after] = await replacePictures(accountId, changes, (files) => ({
      picture: newPicture ?? (keepsPicture ? files.picture : null),
      cover_picture: newCoverPicture ?? (keepsCoverPicture ? files.cover_picture : null),
    }));
  } catch (error) {
    await deletePictures([newPicture, newCoverPicture].filter((file) => file !== undefined));
    throw error;
  }
  const kept = new Set(Object.values(after));
  await deletePictures(Object.values(before).filter((file) => file !== null).filter((file) => !kept.has(file)));
}

/** Gives a new profile its first picture. Throws a `PictureProblem` if it can't be used. */
export async function addPicture(accountId: string, upload: File): Promise<void> {
  const picture = await savePicture(accountId, upload, "picture");
  let before: PictureFiles;
  try {
    [before] = await replacePictures(accountId, {}, (files) => ({ ...files, picture }));
  } catch (error) {
    await deletePictures([picture]);
    throw error;
  }
  // Another tab can have added one meanwhile. If this fails, the new one is on the page already, and stays.
  if (before.picture) await deletePictures([before.picture]);
}

/**
 * Saves `changes` and the pictures that `next` picks, and returns the files before and after. Another tab can save
 * at the same time, so this only writes over the files that it has read. Otherwise it would leave one that nobody deletes.
 */
async function replacePictures(
  accountId: string,
  changes: object,
  next: (before: PictureFiles) => PictureFiles,
): Promise<[before: PictureFiles, after: PictureFiles]> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const before = await pictureFilesOf(accountId);
    if (!before) break;
    const after = next(before);
    const update = serverClient()
      .from("profiles")
      .update({ ...changes, ...after })
      .eq("account_id", accountId);
    for (const column of ["picture", "cover_picture"] as const) {
      const file = before[column];
      if (file) update.eq(column, file);
      else update.is(column, null);
    }
    const { data, error } = await update.select("account_id");
    if (error) throw error;
    if (data.length > 0) return [before, after];
  }
  throw new Error("The profile was deleted, or kept changing, during the save");
}

/** The song, if it is theirs to show first. */
async function ownSong(accountId: string, songId: string | null): Promise<string | null> {
  if (!songId) return null;
  const { data, error } = await serverClient()
    .from("songs")
    .select("id")
    .eq("id", songId)
    .eq("account_id", accountId)
    .maybeSingle();
  if (error) throw error;
  return data ? songId : null;
}

/** For when an account goes. The database deletes the profile itself, but not its files. */
export async function deletePicturesOf(accountId: string): Promise<void> {
  const files = await pictureFilesOf(accountId);
  if (files) await deletePictures(Object.values(files).filter((file) => file !== null));
}
