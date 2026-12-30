import type { EmailList } from "./email-lists";

type Listener = (list: EmailList) => void;

let listener: Listener | undefined;
/** Somebody can join before the page's scripts load. The form then says so before anything listens. */
let waiting: EmailList | undefined;

/** Called by the form that somebody joined with. A page can have several. */
export function announceJoined(list: EmailList) {
  if (listener) listener(list);
  else waiting = list;
}

/** Takes one listener. Returns the way to stop listening. */
export function onJoined(next: Listener) {
  listener = next;
  if (waiting) {
    next(waiting);
    waiting = undefined;
  }
  return () => {
    listener = undefined;
  };
}
