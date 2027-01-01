"use client";

import { useRef, useState } from "react";
import { Button, buttonVariants } from "@composer/ui/components/button";

import type { PictureKind } from "@/lib/songs/profile-settings";

import { shrinkPicture } from "./shrink-picture";

/** A picture on the page now, one that was just picked, the one from Google, or none. */
interface PictureChoice {
  address: string | null;
  upload?: File;
  isGoogles?: boolean;
}

/** The picture that someone is choosing for their page. */
export function useOwnPicture(kind: PictureKind, start: PictureChoice) {
  const [choice, setChoice] = useState(start);
  const [problem, setProblem] = useState<string>();
  /** A picture that is still being shrunk. A later choice takes its place. */
  const shrinking = useRef<File | null>(null);
  const [isShrinking, setIsShrinking] = useState(false);

  function choose(next: PictureChoice | null, nextProblem?: string) {
    shrinking.current = null;
    setIsShrinking(false);
    setProblem(nextProblem);
    if (next) setChoice(next);
  }

  async function pick(file: File) {
    shrinking.current = file;
    setIsShrinking(true);
    const upload = await shrinkPicture(file, kind).catch(() => null);
    if (shrinking.current !== file) return;
    if (upload) choose({ address: URL.createObjectURL(upload), upload });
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

/** Ways to change the picture, without the picture itself. */
export function PictureButtons({ picture, googlePicture }: { picture: OwnPicture; googlePicture?: string }) {
  return (
    <>
      <PictureInput label="Upload picture" onPick={(file) => void picture.pick(file)} />
      {googlePicture && !picture.isGoogles && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => picture.choose({ address: googlePicture, isGoogles: true })}
        >
          Use Google picture
        </Button>
      )}
      {picture.address && (
        <Button variant="quiet" size="sm" onClick={() => picture.choose({ address: null })}>
          Remove picture
        </Button>
      )}
    </>
  );
}

export function PictureInput({ label, onPick }: { label: string; onPick: (file: File) => void }) {
  return (
    <span
      data-slot="button"
      data-variant="outline"
      className={`relative overflow-hidden has-focus-visible:ring-2 has-focus-visible:ring-ring ${buttonVariants({ variant: "outline", size: "sm" })}`}
    >
      <span aria-hidden>{label}</span>
      {/* eslint-disable-next-line no-restricted-syntax -- invisible, on top of what looks like a button */}
      <input
        type="file"
        aria-label={label}
        accept="image/*"
        className="absolute inset-0 cursor-pointer opacity-0"
        onChange={(event) => {
          const [file] = event.target.files ?? [];
          if (file) onPick(file);
          // So that picking the same file again counts.
          event.target.value = "";
        }}
      />
    </span>
  );
}
