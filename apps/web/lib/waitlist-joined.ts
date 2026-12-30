const EVENT = "composer:waitlist-joined";

/** Called by the form that somebody joined with. A page can have several. */
export function announceWaitlistJoined() {
  window.dispatchEvent(new Event(EVENT));
}

/** Returns the way to stop listening. */
export function onWaitlistJoined(listener: () => void) {
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
