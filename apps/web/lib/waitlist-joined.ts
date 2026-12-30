let listener: (() => void) | undefined;
/** Somebody can join before the page's scripts load. The form then says so before anything listens. */
let isWaiting = false;

/** Called by the form that somebody joined with. A page can have several. */
export function announceWaitlistJoined() {
  if (listener) listener();
  else isWaiting = true;
}

/** Takes one listener. Returns the way to stop listening. */
export function onWaitlistJoined(next: () => void) {
  listener = next;
  if (isWaiting) {
    isWaiting = false;
    next();
  }
  return () => {
    listener = undefined;
  };
}
