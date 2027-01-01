import { ipcMain } from "electron";
import { z } from "zod";
import { MAX_SONG_BYTES, publishSongSchema } from "@composer/cloud/songs-contract";

import { IPC_CHANNELS } from "../../shared/ipc";
import type { ComposerCredits } from "../composer-credits";
import { openInBrowser } from "../open-in-browser";
import type { TrustedWindow } from "./trusted-window";

/** 30 MB over a slow connection. */
const PUBLISH_TIMEOUT_MS = 10 * 60_000;

const mp3Schema = z.instanceof(Uint8Array).refine(({ byteLength }) => byteLength > 0 && byteLength <= MAX_SONG_BYTES);

export function registerSongsIpcHandlers(
  trustedWindow: TrustedWindow,
  credits: Pick<ComposerCredits, "songsClient">,
): void {
  ipcMain.handle(IPC_CHANNELS.songsPublish, async (event, song: unknown, mp3: unknown) => {
    trustedWindow(event);
    const details = publishSongSchema.parse(song);
    const client = await credits.songsClient();
    if (!client) throw new Error("Sign in to Composer to publish a song.");
    const { url } = await client.publishSong(details, mp3Schema.parse(mp3), AbortSignal.timeout(PUBLISH_TIMEOUT_MS));
    // The song is up either way, so this must not look like a failure.
    const isPageOpen = await openInBrowser(url).then(
      () => true,
      () => false,
    );
    return { url, isPageOpen };
  });
}
