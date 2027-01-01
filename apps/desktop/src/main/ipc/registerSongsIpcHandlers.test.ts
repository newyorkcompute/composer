import { beforeEach, expect, it, vi } from "vitest";

import { IPC_CHANNELS } from "../../shared/ipc";
import { handlers, invoke, rejectUntrusted } from "../../test/ipc-handlers";
import { openInBrowser } from "../open-in-browser";
import { registerSongsIpcHandlers } from "./registerSongsIpcHandlers";

vi.mock("electron", async () => ({
  ipcMain: (await import("../../test/ipc-handlers")).ipcMain,
}));
vi.mock("../open-in-browser");

const SONG = {
  artistName: "Mara Voss",
  title: "Easy Now",
  description: "",
  lyrics: "",
  genre: "",
  cover: "easy-now",
  seconds: 61,
  loudness: [100],
  aiCompanies: [],
  isListed: true,
  hasRights: true,
};
const MP3 = new Uint8Array([1, 2]);
const trustedWindow = vi.fn();
const publishSong = vi.fn();
const songsClient = vi.fn();
const publish = async (song: unknown, mp3: unknown) => invoke(IPC_CHANNELS.songsPublish, song, mp3);

beforeEach(() => {
  handlers.clear();
  vi.resetAllMocks();
  songsClient.mockResolvedValue({ publishSong });
  vi.mocked(openInBrowser).mockResolvedValue(undefined);
  publishSong.mockResolvedValue({ url: "https://composer.test/songs/abc" });
  registerSongsIpcHandlers(trustedWindow, { songsClient });
});

it("publishes a song and opens its page", async () => {
  expect(await publish(SONG, MP3)).toEqual({ url: "https://composer.test/songs/abc", isPageOpen: true });
  expect(publishSong).toHaveBeenCalledExactlyOnceWith(SONG, MP3, expect.any(AbortSignal));
  expect(openInBrowser).toHaveBeenCalledExactlyOnceWith("https://composer.test/songs/abc");
});

it("still says that the song is up when no browser opens", async () => {
  vi.mocked(openInBrowser).mockRejectedValue(new Error("No browser"));
  expect(await publish(SONG, MP3)).toEqual({ url: "https://composer.test/songs/abc", isPageOpen: false });
});

it("sends nothing without the right to publish, without audio, or when signed out", async () => {
  await expect(publish({ ...SONG, hasRights: false }, MP3)).rejects.toThrow();
  await expect(publish(SONG, new Uint8Array())).rejects.toThrow();
  songsClient.mockResolvedValue(null);
  await expect(publish(SONG, MP3)).rejects.toThrow("Sign in");
  expect(publishSong).not.toHaveBeenCalled();
});

it("refuses other windows", async () => {
  rejectUntrusted(trustedWindow);
  await expect(publish(SONG, MP3)).rejects.toThrow();
  expect(publishSong).not.toHaveBeenCalled();
});
