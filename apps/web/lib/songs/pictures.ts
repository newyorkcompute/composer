import "server-only";
import { randomBytes } from "node:crypto";
import sharp from "sharp";

import { callDatabase, serverClient } from "../supabase/clients";
import { coverColor } from "./cover-color";
import { checkPicture } from "./picture-check";
import { PICTURE_SIZES, type PictureKind } from "./profile-settings";

/** Larger than any camera's picture, and small enough to open without running out of memory. */
const MAX_PIXELS = 50_000_000;
/** How long browsers and Supabase keep a copy. A new picture has a new name, so only a takedown waits for this. */
const CACHE_SECONDS = "3600";

const files = () => serverClient().storage.from("profile-pictures");

/** The address of a picture, which anyone can open. */
export const pictureAddress = (file: string) => files().getPublicUrl(file).data.publicUrl;

/** The file is no picture that we can read, looks wrong to the model, and so on. */
export class PictureProblem extends Error {}

/** Cuts and shrinks a picture, and leaves out what cameras write into it, such as where it was taken. */
async function prepare(upload: Blob, kind: PictureKind): Promise<Uint8Array> {
  try {
    return await sharp(await upload.arrayBuffer(), { limitInputPixels: MAX_PIXELS })
      .rotate()
      .resize({ ...PICTURE_SIZES[kind], fit: "cover" })
      .flatten({ background: "white" })
      .jpeg({ quality: 80, mozjpeg: true })
      .toBuffer();
  } catch {
    throw new PictureProblem("We couldn’t open that picture. Try a JPEG or PNG.");
  }
}

/** Checks a picture and saves it. Returns it with the name of its file, or throws a `PictureProblem`. */
async function checkAndSave(accountId: string, upload: Blob, kind: PictureKind) {
  const picture = await prepare(upload, kind);
  // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- only a real picture takes a turn
  const hasTurn = await callDatabase("take_song_turn", {
    p_account: accountId,
    p_kind: "picture",
    p_most_soon: 10,
    p_most_daily: 30,
  });
  if (!hasTurn) throw new PictureProblem("You’ve changed your pictures a lot today. Try again tomorrow.");
  const verdict = await checkPicture(picture);
  if (verdict === "refused") {
    throw new PictureProblem("That picture can’t go on a public page. Sexual, violent and hateful pictures aren’t allowed.");
  }
  if (verdict === "unchecked") {
    throw new PictureProblem("We couldn’t check your picture just now. Try again in a few minutes.");
  }
  const file = `${randomBytes(16).toString("base64url")}.jpg`;
  const { error } = await files().upload(file, picture, { contentType: "image/jpeg", cacheControl: CACHE_SECONDS });
  if (error) throw error;
  return { file, picture };
}

/** Checks a picture and saves it. Returns the name of its file, or throws a `PictureProblem`. */
export async function savePicture(accountId: string, upload: Blob, kind: Exclude<PictureKind, "songCover">): Promise<string> {
  return (await checkAndSave(accountId, upload, kind)).file;
}

/** As it is saved with a song. */
export interface OwnCover {
  cover_picture: string;
  cover_color: string;
}

/** The same for a song's cover, with the color that goes behind the song. */
export async function saveSongCover(accountId: string, upload: Blob): Promise<OwnCover> {
  const { file, picture } = await checkAndSave(accountId, upload, "songCover");
  return { cover_picture: file, cover_color: await coverColor(picture) };
}

export async function deletePictures(names: string[]): Promise<void> {
  if (names.length === 0) return;
  const { error } = await files().remove(names);
  if (error) throw error;
}
