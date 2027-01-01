import "server-only";

import type { Account } from "../account";
import { PictureProblem } from "./pictures";
import { PICTURE_SIZES } from "./profile-settings";

const TIMEOUT_MS = 10_000;

/**
 * Someone's picture at Google, as if they had uploaded it. A profile shows our own copy, so that a visitor's browser
 * asks Google for nothing and the picture gets the same check as any other.
 */
export async function googlePicture({ picture }: Account): Promise<File> {
  const problem = () => new PictureProblem("We couldn’t get your picture from Google. Try again, or upload one.");
  if (!picture) throw problem();
  try {
    const { origin, pathname } = new URL(picture);
    // It ends in the size, usually 96 pixels. People can change their own address, so this also keeps out a huge one.
    const address = `${origin}${pathname.replace(/(=[^=/]*)?$/, `=s${PICTURE_SIZES.picture.width}-c`)}`;
    // `currentAccount` only lets addresses at Google through, and this may not lead elsewhere.
    const response = await fetch(address, { redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`Google answered ${response.status}`);
    return new File([await response.arrayBuffer()], "google");
  } catch (error) {
    console.error("A picture could not be loaded from Google:", error);
    throw problem();
  }
}
