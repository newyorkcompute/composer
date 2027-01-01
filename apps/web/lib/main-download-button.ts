import { useSyncExternalStore } from "react";

const CHANGED = "composer:main-download-button";
/** The page's own download buttons, and whether each is on screen and not under the header. */
const buttons = new Map<Element, boolean>();

const changed = () => window.dispatchEvent(new Event(CHANGED));

/** False on a page without a button too. */
const areAllOutOfView = () => buttons.size > 0 && ![...buttons.values()].includes(true);

/** Follows whether one of the page's own download buttons can be seen. */
export function watchMainDownloadButton(button: Element | null) {
  if (!button) return;
  const headerHeight = getComputedStyle(button).getPropertyValue("--header-height").trim();
  // Until the browser says otherwise, so that the header's button doesn't flash.
  buttons.set(button, true);
  const visibility = new IntersectionObserver(
    (entries) => {
      buttons.set(button, entries.at(-1)?.isIntersecting !== false);
      changed();
    },
    { rootMargin: `-${headerHeight} 0px 0px` },
  );
  visibility.observe(button);
  return () => {
    visibility.disconnect();
    buttons.delete(button);
    changed();
  };
}

export function useIsMainDownloadButtonOutOfView() {
  return useSyncExternalStore(subscribe, areAllOutOfView, () => false);
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  return () => window.removeEventListener(CHANGED, onChange);
}
