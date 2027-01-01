"use client";

import { Button, buttonVariants } from "@composer/ui/components/button";

import type { OwnPicture } from "./own-picture";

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
