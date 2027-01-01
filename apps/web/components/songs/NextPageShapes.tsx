"use client";

import { useLinkStatus } from "next/link";
import { createPortal } from "react-dom";

import { ProfileShapes, SongShapes } from "./page-shapes";

/**
 * Inside a link: covers the page with the shapes of the next one while that loads. A `loading.tsx` can't do this,
 * because it would also slow down the page for everyone who opens it directly.
 */
export function NextPageShapes({ page }: { page: "song" | "profile" }) {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return createPortal(
    <div role="status" aria-label="Loading the page" className="next-page-shapes">
      {page === "song" ? <SongShapes /> : <ProfileShapes />}
    </div>,
    // react-doctor-disable-next-line react-doctor/no-unguarded-browser-global-in-render-or-hook-init -- only after a click
    document.body,
  );
}
