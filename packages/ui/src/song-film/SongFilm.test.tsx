// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SongFilm, useFilmPlayback } from "./SongFilm";

const PROMPT = "Ask Composer anything…";
const FINISHED = "Done. Everything else is the same.";

function Film({ opensOnSong }: { opensOnSong?: boolean }) {
  return <SongFilm playback={useFilmPlayback()} opensOnSong={opensOnSong} />;
}

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const currentStep = () => screen.getByRole("button", { current: "step" }).textContent;

/**
 * The longest step that the film takes at once. Drawing all 60 frames a second is slow
 * under test.
 */
const FRAME_MS = 100;

/** Lets the film run. It starts once the page says that it is in view. */
const runFor = (seconds: number) =>
  act(async () => {
    await Promise.resolve();
    // The async clock would really wait after every frame.
    vi.advanceTimersByTime(seconds * 1000);
  });

function preferReducedMotion() {
  vi.spyOn(window, "matchMedia").mockImplementation(
    () => Object.assign(new EventTarget(), { matches: true }) as unknown as MediaQueryList,
  );
}

// Drawing the film takes seconds on a busy machine.
describe("SongFilm", { timeout: 20_000 }, () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    vi.stubGlobal("requestAnimationFrame", (draw: FrameRequestCallback) =>
      setTimeout(() => draw(performance.now()), FRAME_MS),
    );
    vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("makes the song step by step", async () => {
    render(<Film />);
    expect(screen.getByText(PROMPT)).toBeVisible();
    expect(currentStep()).toBe("Drop in a recording");
    expect(screen.queryByText("AI")).toBeNull();

    await runFor(3.5);
    expect(screen.getByText("Composing")).toBeVisible();
    expect(currentStep()).toBe("Ask for the parts");

    await runFor(1);
    expect(screen.getByText("Three parts that fit your guitar")).toBeVisible();
    expect(screen.getAllByText("AI").length).toBeGreaterThan(0);

    await runFor(4);
    expect(screen.getByText(FINISHED)).toBeVisible();
    expect(currentStep()).toBe("Change only some bars");
  });

  it("starts over at the end", async () => {
    render(<Film opensOnSong />);
    expect(screen.getAllByText("AI").length).toBeGreaterThan(0);

    await runFor(2.5);
    expect(screen.getByText(PROMPT)).toBeVisible();
    expect(screen.queryByText("AI")).toBeNull();
  });

  it("holds the picture while it is paused, and goes on from there", async () => {
    render(<Film />);
    await runFor(3.5);
    press("Pause the animation");
    await runFor(5);
    expect(screen.getByText("Composing")).toBeVisible();

    press("Play the animation");
    await runFor(1);
    expect(screen.getByText("Three parts that fit your guitar")).toBeVisible();
  });

  it("goes to the step that someone picks", async () => {
    render(<Film />);
    press("Change only some bars");
    await runFor(0.1);
    expect(currentStep()).toBe("Change only some bars");
    await runFor(3.5);
    expect(screen.getByText(FINISHED)).toBeVisible();
  });

  it("can open on the finished song", () => {
    render(<Film opensOnSong />);
    expect(screen.getByText(FINISHED)).toBeVisible();
  });

  it("stays still for people who prefer less motion, until they press play", async () => {
    preferReducedMotion();
    render(<Film />);
    await runFor(5);
    expect(screen.getByText(FINISHED)).toBeVisible();

    press("Drop in a recording");
    await runFor(5);
    expect(screen.getByText(PROMPT)).toBeVisible();
    expect(currentStep()).toBe("Drop in a recording");

    press("Play the animation");
    await runFor(3.5);
    expect(screen.getByText("Composing")).toBeVisible();
  });
});
