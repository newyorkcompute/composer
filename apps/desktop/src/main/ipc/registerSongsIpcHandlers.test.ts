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

const URL_OF_SONG = "https://composer.test/songs/abc";
const open = async (song: unknown) => invoke(IPC_CHANNELS.songsOpen, song);

it("publishes a song, then opens its page or a post about it", async () => {
  expect(await publish(SONG, MP3)).toBe(URL_OF_SONG);
  expect(publishSong).toHaveBeenCalledExactlyOnceWith(SONG, MP3, expect.any(AbortSignal));
  expect(openInBrowser).not.toHaveBeenCalled();

  await open({ url: URL_OF_SONG, title: "Easy Now", place: "page" });
  expect(openInBrowser).toHaveBeenLastCalledWith(URL_OF_SONG);

  await open({ url: URL_OF_SONG, title: "Salt & Sand?", place: "x" });
  const post = new URL(vi.mocked(openInBrowser).mock.lastCall![0]);
  expect(post.origin + post.pathname).toBe("https://x.com/intent/post");
  expect(post.searchParams.get("text")).toContain("Salt & Sand?");
  expect(post.searchParams.get("url")).toBe(URL_OF_SONG);
});

it("opens nothing that it didn't publish", async () => {
  await publish(SONG, MP3);
  await expect(open({ url: "https://evil.test", title: "", place: "page" })).rejects.toThrow();
  await expect(open({ url: URL_OF_SONG, title: "", place: "elsewhere" })).rejects.toThrow();
  rejectUntrusted(trustedWindow);
  await expect(open({ url: URL_OF_SONG, title: "", place: "page" })).rejects.toThrow();
  expect(openInBrowser).not.toHaveBeenCalled();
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
