import { useLayoutEffect, type RefObject } from "react";

/** Next keeps a page that someone leaves, hidden, and its sound would go on with no way to stop it. */
export function usePauseOnLeave(audioRef: RefObject<HTMLAudioElement | null>) {
  useLayoutEffect(() => {
    const audio = audioRef.current;
    return () => audio?.pause();
  }, [audioRef]);
}
