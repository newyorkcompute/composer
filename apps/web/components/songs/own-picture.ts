import { useEffect, useRef, useState } from "react";
import { shrinkPicture } from "@composer/ui/lib/shrink-picture";

import { PICTURE_SIZES, type PictureKind } from "@/lib/songs/profile-settings";

/** A picture on the page now, one that was just picked, the one from Google, or none. */
interface PictureChoice {
  address: string | null;
  upload?: File;
  isGoogles?: boolean;
}

/** The picture that someone is choosing for their page or a song. */
export function useOwnPicture(kind: PictureKind, start: PictureChoice) {
  const [choice, setChoice] = useState(start);
  const [problem, setProblem] = useState<string>();
  /** A picture that is still being shrunk. A later choice takes its place. */
  const shrinking = useRef<File | null>(null);
  const [isShrinking, setIsShrinking] = useState(false);

  // Frees the preview's memory once another choice takes its place.
  useEffect(() => {
    const { address, upload } = choice;
    if (upload && address) return () => URL.revokeObjectURL(address);
  }, [choice]);

  function choose(next: PictureChoice | null, nextProblem?: string) {
    shrinking.current = null;
    setIsShrinking(false);
    setProblem(nextProblem);
    if (next) setChoice(next);
  }

  async function pick(file: File) {
    shrinking.current = file;
    setIsShrinking(true);
    const picture = await shrinkPicture(file, PICTURE_SIZES[kind]).catch(() => null);
    if (shrinking.current !== file) return;
    if (picture) {
      const upload = new File([picture], `${kind}.jpg`, { type: picture.type });
      choose({ address: URL.createObjectURL(upload), upload });
    }
    else choose(null, "We couldn’t open that picture. Try a JPEG or PNG.");
  }

  return { ...choice, choose, pick, problem, isShrinking, isNew: Boolean(choice.upload ?? choice.isGoogles) };
}
export type OwnPicture = ReturnType<typeof useOwnPicture>;

/** Writes the choice of someone's own picture into the form, as `newPictureSchema` reads it. */
export function setPictureIn(form: FormData, { upload, isGoogles = false }: OwnPicture) {
  if (upload) form.set("picture", upload);
  form.set("usesGooglePicture", String(isGoogles));
}
