"use client";

import { useSearchParams } from "next/navigation";

import { PICTURE_MISSING } from "@/lib/songs/profile-settings";

/** For someone whose page was just made, but whose picture couldn't go on it. */
export function PictureMissing() {
  if (!useSearchParams().has(PICTURE_MISSING)) return null;
  return (
    <p role="status" className="mt-5 rounded-xl border px-4 py-3 text-pretty">
      Your page is ready, but we couldn’t add your picture. Try again or pick another in Edit profile.
    </p>
  );
}
