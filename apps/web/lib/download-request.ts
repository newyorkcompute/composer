const REQUESTED = "composer:download-requested";
/** Stays true until the home page's download button is there to answer. */
let isWaiting = false;

/** Asks the home page to start the download, now or once it opens. */
export function requestDownload() {
  isWaiting = true;
  window.dispatchEvent(new Event(REQUESTED));
}

export function onDownloadRequest(start: () => void) {
  const answer = () => {
    if (!isWaiting) return;
    isWaiting = false;
    start();
  };
  answer();
  window.addEventListener(REQUESTED, answer);
  return () => window.removeEventListener(REQUESTED, answer);
}
