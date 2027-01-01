import Link from "next/link";
import type { ComponentProps } from "react";

import { personPath } from "@/lib/songs/handles";

import { NextPageShapes } from "./NextPageShapes";

type Props = Omit<ComponentProps<typeof Link>, "href" | "transitionTypes">;

/** To a song's page, which loads as soon as the link is in view. */
export function SongLink({ id, children, ...props }: Props & { id: string }) {
  return (
    <Link prefetch {...props} href={`/songs/${id}`} transitionTypes={[`song-${id}`]}>
      {children}
      <NextPageShapes page="song" />
    </Link>
  );
}

/** To someone's page, which loads as soon as the link is in view. */
export function ProfileLink({ handle, children, ...props }: Props & { handle: string }) {
  return (
    <Link prefetch {...props} href={personPath(handle)} transitionTypes={[`person-${handle}`]}>
      {children}
      <NextPageShapes page="profile" />
    </Link>
  );
}
