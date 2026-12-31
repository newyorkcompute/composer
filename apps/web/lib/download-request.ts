const REQUESTED = "composer:download-requested";
/** A visit to the home page that starts later than this is not the one that the click asked for. */
const LONGEST_WAIT_MS = 10_000;
/** Set until the home page's download button is there to answer. */
let requestedAt: number | null = null;

/** Asks the home page to start the download, now or once it opens. */
export function requestDownload() {
  requestedAt = performance.now();
  window.dispatchEvent(new Event(REQUESTED));
}

export function onDownloadRequest(start: () => void) {
  const answer = () => {
    if (requestedAt === null) return;
    const waited = performance.now() - requestedAt;
    requestedAt = null;
    if (waited < LONGEST_WAIT_MS) start();
  };
  answer();
  window.addEventListener(REQUESTED, answer);
  return () => window.removeEventListener(REQUESTED, answer);
}
