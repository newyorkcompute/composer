import { ipcMain } from "electron";
import { z } from "zod";
import { MAX_SONG_BYTES, publishSongSchema } from "@composer/cloud/songs-contract";

import { IPC_CHANNELS, SONG_PLACES, type SongPlace } from "../../shared/ipc";
import type { ComposerCredits } from "../composer-credits";
import { openInBrowser } from "../open-in-browser";
import type { TrustedWindow } from "./trusted-window";

/** 30 MB over a slow connection. */
const PUBLISH_TIMEOUT_MS = 10 * 60_000;

const mp3Schema = z.instanceof(Uint8Array).refine(({ byteLength }) => byteLength > 0 && byteLength <= MAX_SONG_BYTES);

const openSongSchema = z.object({ url: z.string(), title: z.string(), place: z.enum(SONG_PLACES) });

function addressAt({ url, title, place }: { url: string; title: string; place: SongPlace }): string {
  if (place === "page") return url;
  return `https://x.com/intent/post?${new URLSearchParams({ text: `“${title}”, made with Composer`, url })}`;
}

export function registerSongsIpcHandlers(
  trustedWindow: TrustedWindow,
  credits: Pick<ComposerCredits, "songsClient">,
): void {
  /** What our server said about songs from this session, so that a window can't open any other address. */
  const published = new Set<string>();

  ipcMain.handle(IPC_CHANNELS.songsPublish, async (event, song: unknown, mp3: unknown) => {
    trustedWindow(event);
    const details = publishSongSchema.parse(song);
    const client = await credits.songsClient();
    if (!client) throw new Error("Sign in to Composer to publish a song.");
    const { url } = await client.publishSong(details, mp3Schema.parse(mp3), AbortSignal.timeout(PUBLISH_TIMEOUT_MS));
    published.add(url);
    return url;
  });

  ipcMain.handle(IPC_CHANNELS.songsOpen, async (event, song: unknown) => {
    trustedWindow(event);
    const details = openSongSchema.parse(song);
    if (!published.has(details.url)) throw new Error("Composer didn’t publish that song.");
    await openInBrowser(addressAt(details));
  });
}
