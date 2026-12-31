"use client";

import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";

import {
  cameraAt,
  dragAt,
  FILM_SECONDS,
  FILM_STEPS,
  pictureAt,
  playheadAt,
  pointerAt,
  rangeAt,
  STILL,
} from "./film";

/** A window that was hidden goes on where it stopped. */
const LONGEST_FRAME_SECONDS = 0.1;
/** Pixels a second above which a camera move blurs. */
const BLUR_SPEED = 900;
const MAX_BLUR = 2.5;

/** The elements that move on every frame. */
interface FilmParts {
  world: RefObject<HTMLDivElement | null>;
  timeline: RefObject<HTMLDivElement | null>;
  playhead: RefObject<HTMLDivElement | null>;
  pointer: RefObject<SVGSVGElement | null>;
  recording: RefObject<HTMLDivElement | null>;
  range: RefObject<HTMLDivElement | null>;
}

interface FilmOptions extends FilmParts {
  playback: FilmPlayback;
  /** Whether it opens on the finished song. */
  opensOnSong: boolean;
}

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const prefersReducedMotion = () => Boolean(window.matchMedia(REDUCED_MOTION).matches);

export interface FilmPlayback {
  isPlaying: boolean;
  isReduced: boolean;
  /** It waits as a still picture for someone who asked for less motion. */
  isStill: boolean;
  /** Null goes back to what the person's motion setting says. */
  choose: (isPlaying: boolean | null) => void;
}

/** Whether the film plays, for the page that shows it and whatever moves along with it. */
export function useFilmPlayback(): FilmPlayback {
  const isReduced = useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => false);
  /** Null until someone pressed play or pause. */
  const [choice, choose] = useState<boolean | null>(null);
  return {
    isPlaying: choice ?? !isReduced,
    isReduced,
    isStill: isReduced && choice === null,
    choose,
  };
}

/**
 * Plays the film. What moves on every frame is written straight to the elements,
 * and React only draws again when something happened. With reduced motion it is
 * a still picture until someone presses play.
 */
export function useFilm({
  world,
  timeline,
  playhead,
  pointer,
  recording,
  range,
  playback: { isPlaying, isReduced, isStill, choose },
  opensOnSong,
}: FilmOptions) {
  const [stillAt, setStillAt] = useState<number>(STILL);

  const start = isStill || opensOnSong ? STILL : 0;
  const time = useRef(start);
  const [picture, setPicture] = useState(() => pictureAt(start));

  const draw = useEffectEvent((elapsed: number) => {
    const now = time.current;
    const next = pictureAt(now);
    setPicture((current) =>
      JSON.stringify(current) === JSON.stringify(next) ? current : next,
    );
    if (!world.current || !timeline.current || !playhead.current) return;
    if (!pointer.current || !recording.current || !range.current) return;

    const size = { width: world.current.offsetWidth, height: world.current.offsetHeight };
    const centerX = size.width / 2;
    const centerY = size.height / 2;
    const camera = isStill ? { x: 0, y: 0, zoom: 1, tilt: 0 } : cameraAt(now, size);
    world.current.style.transform = [
      `translate(${centerX}px, ${centerY}px)`,
      `rotateY(${camera.tilt}deg) rotateX(${Math.abs(camera.tilt) * 0.6}deg)`,
      `translate(${camera.x - centerX}px, ${camera.y - centerY}px) scale(${camera.zoom})`,
    ].join(" ");
    let blur = 0;
    if (elapsed > 0 && now > elapsed) {
      const before = cameraAt(now - elapsed, size);
      const speed = Math.hypot(camera.x - before.x, camera.y - before.y) / elapsed;
      blur = Math.min(MAX_BLUR, Math.max(0, speed / BLUR_SPEED - 1));
    }
    world.current.style.filter = blur > 0 ? `blur(${blur.toFixed(1)}px)` : "";

    const { offsetLeft: left, offsetWidth: width } = timeline.current;
    const { x, y, opacity } = pointerAt(now);
    pointer.current.style.transform = `translate(${left + x * width}px, ${y}px)`;
    pointer.current.style.opacity = String(isStill ? 0 : opacity);
    const drag = isStill ? null : dragAt(now);
    recording.current.style.transform = drag
      ? `translate(${drag.x * width}px, ${drag.y}px) rotate(${drag.tilt}deg)`
      : "";
    range.current.style.transform = `scaleX(${rangeAt(now)})`;
    playhead.current.style.transform = playheadAt(now);
  });

  useEffect(() => {
    if (!isPlaying) {
      if (isStill) time.current = stillAt;
      draw(0);
      if (!world.current) return;
      const resize = new ResizeObserver(() => draw(0));
      resize.observe(world.current);
      return () => resize.disconnect();
    }
    let last = 0;
    let frame = 0;
    const tick = (now: number) => {
      const elapsed = Math.min(LONGEST_FRAME_SECONDS, Math.max(0, (now - last) / 1000));
      last = now;
      time.current = (time.current + elapsed) % FILM_SECONDS;
      draw(elapsed);
      frame = requestAnimationFrame(tick);
    };
    // Someone who scrolled past it shouldn't pay for frames nobody sees.
    const visibility = new IntersectionObserver((entries) => {
      cancelAnimationFrame(frame);
      if (!entries.at(-1)?.isIntersecting) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    });
    if (world.current) visibility.observe(world.current);
    return () => {
      visibility.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [isPlaying, isStill, stillAt, world]);

  return {
    picture,
    showStep(index: number) {
      const step = FILM_STEPS[index]!;
      if (isReduced && !isPlaying) {
        setStillAt(step.still);
        choose(null);
        return;
      }
      time.current = step.from;
      choose(true);
    },
    togglePlaying() {
      if (isStill) time.current = 0;
      choose(!isPlaying);
    },
  };
}
