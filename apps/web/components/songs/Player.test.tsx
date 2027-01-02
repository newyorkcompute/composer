// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Button } from "@composer/ui/components/button";

import { PlayerProvider, usePlayer, type PlayerSong } from "./Player";
import { SongPlayback } from "./SongPlayback";
import { PlayButton } from "./SongPlayer";

vi.mock("next/image", () => ({ default: () => null }));

const song = (id: string): PlayerSong => ({
  id,
  title: id,
  cover: "easy-now",
  cover_picture: null,
  seconds: 60,
  loudness: [50, 80],
  artist: { name: "Mara" },
});
const FIRST = song("First");
const SECOND = song("Second");

let isPaused: boolean;
beforeEach(() => {
  isPaused = true;
  const setPaused = (paused: boolean) =>
    function (this: HTMLMediaElement) {
      isPaused = paused;
      fireEvent(this, new Event(paused ? "pause" : "play"));
    };
  const media = window.HTMLMediaElement.prototype;
  vi.spyOn(media, "paused", "get").mockImplementation(() => isPaused);
  vi.spyOn(media, "pause").mockImplementation(setPaused(true));
  vi.spyOn(media, "play").mockImplementation(function (this: HTMLMediaElement) {
    setPaused(false).call(this);
    return Promise.resolve();
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function List() {
  const { play, moveTo, remove } = usePlayer();
  return (
    <>
      <Button onClick={() => play(FIRST, { queue: [FIRST, SECOND] })}>Play the list</Button>
      <Button onClick={() => moveTo(FIRST, 30)}>Middle of the first</Button>
      <Button onClick={() => moveTo({ ...SECOND, seconds: 120 }, 30)}>Same moment of a longer one</Button>
      <Button onClick={() => remove(FIRST.id)}>Delete</Button>
    </>
  );
}

const site = (page: React.ReactNode) => <PlayerProvider>{page}</PlayerProvider>;
const songPage = (shown: PlayerSong) =>
  site(
    <SongPlayback key={shown.id} song={shown}>
      <main>
        <PlayButton />
      </main>
    </SongPlayback>,
  );
const audio = () => document.querySelector("audio")!;
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const pageButton = () => document.querySelector("main button")!.getAttribute("aria-label");

it("goes on with a song when another page opens, and the song's own page has its controls", () => {
  const { rerender } = render(site(<List />));
  press("Play the list");
  const player = audio();

  rerender(songPage(SECOND));
  expect(audio()).toBe(player);
  expect(isPaused).toBe(false);
  expect(pageButton()).toBe("Play Second");

  rerender(songPage(FIRST));
  expect(isPaused).toBe(false);
  expect(pageButton()).toBe("Pause First");
});

it("plays the next song of a list after its page is gone", () => {
  const { rerender } = render(site(<List />));
  press("Play the list");
  rerender(site(null));
  isPaused = true;
  fireEvent.ended(audio());
  expect(audio().src).toContain("/api/songs/Second/audio");
  expect(isPaused).toBe(false);
});

it("stops a song that is deleted", () => {
  render(site(<List />));
  press("Play the list");
  press("Delete");
  expect(isPaused).toBe(true);
  expect(screen.queryByRole("region", { name: "Player" })).toBeNull();
});

it("draws the right part of a paused wave when a longer song takes over at the same moment", () => {
  render(site(<List />));
  const played = () => document.querySelector<HTMLElement>(".song-player [style*=clip-path]")!.style.clipPath;
  press("Middle of the first");
  expect(played()).toBe("inset(0px 50% 0px 0px)");
  press("Same moment of a longer one");
  expect(played()).toBe("inset(0px 75% 0px 0px)");
});
