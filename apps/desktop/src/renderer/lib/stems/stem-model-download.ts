import { MusicCancelledError, unwrapMusicIpcResult } from "@/lib/music/music-ipc";
import { setStemProgress } from "./stem-progress";

let current: { requestId: string; done: Promise<void> } | null = null;
let stoppedByUser = false;

async function run(requestId: string): Promise<void> {
  const { music } = window.composer;
  const unsubscribe = music.onStemModelProgress((download) => setStemProgress({ download }));
  try {
    unwrapMusicIpcResult(await music.downloadStemModel(requestId));
  } catch (error) {
    throw stoppedByUser ? new MusicCancelledError() : error;
  } finally {
    unsubscribe();
    current = null;
    setStemProgress({ download: null });
  }
}

/** Gets what is missing of the model. Everything that needs it waits for the same download. */
export function downloadStemModel(): Promise<void> {
  if (!current) {
    stoppedByUser = false;
    const requestId = crypto.randomUUID();
    current = { requestId, done: run(requestId) };
  }
  return current.done;
}

/** Starts the download for later, unless the user stopped it before. */
export function downloadStemModelInBackground(): void {
  if (stoppedByUser) return;
  // Whatever needs the model next tries again, and shows why it failed.
  downloadStemModel().catch(() => undefined);
}

export function stopStemModelDownload(): void {
  if (!current) return;
  stoppedByUser = true;
  void window.composer.music.cancel(current.requestId);
}
