import { ViewTransition, type ReactNode } from "react";

/**
 * A picture that moves to its place on the next page after a click on a `SongLink` or `ProfileLink` to what it shows.
 * Those name it in their `transitionTypes`, so no other picture moves. A page can hold each one only once.
 */
export function SharedPicture({ of, children }: { of: `song-${string}` | `person-${string}`; children: ReactNode }) {
  return (
    <ViewTransition name={of} share={{ [of]: "shared-picture", default: "none" }} default="none">
      {children}
    </ViewTransition>
  );
}
