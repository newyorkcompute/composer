import { useSyncExternalStore } from "react";

const CHANGED = "composer:main-download-button";
/** False on a page without the button too. */
let isOutOfView = false;

function update(next: boolean) {
  isOutOfView = next;
  window.dispatchEvent(new Event(CHANGED));
}

/** Follows whether the page's own download button is on screen and not under the header. */
export function watchMainDownloadButton(button: Element | null) {
  if (!button) return;
  const headerHeight = getComputedStyle(button).getPropertyValue("--header-height").trim();
  const visibility = new IntersectionObserver(
    (entries) => update(entries.at(-1)?.isIntersecting === false),
    { rootMargin: `-${headerHeight} 0px 0px` },
  );
  visibility.observe(button);
  return () => {
    visibility.disconnect();
    update(false);
  };
}

export function useIsMainDownloadButtonOutOfView() {
  return useSyncExternalStore(subscribe, () => isOutOfView, () => false);
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  return () => window.removeEventListener(CHANGED, onChange);
}
