import { ViewTransition, type ReactNode } from "react";

/** A song's cover, or the picture of a person. */
type Picture = `song-${string}` | `person-${string}`;

/** For a link to the page of this song or person: their picture moves to its place there, and no other one does. */
export const movesPicture = (of: Picture) => [of];

/** A picture that moves to the next page after a click on its `SongLink` or `ProfileLink`. A page can hold each one only once. */
export function SharedPicture({ of, children }: { of: Picture; children: ReactNode }) {
  return (
    <ViewTransition name={of} share={{ [of]: "shared-picture", default: "none" }} default="none">
      {children}
    </ViewTransition>
  );
}
