/**
 * The film as functions of time. One pass of the song is one pass of the camera:
 * 16 seconds, 2 seconds a bar, so new parts land on bar lines.
 */

export const FILM_SECONDS = 16;

/** When the dragged recording lands on its track. */
const DROP = 1;
const FADE_OUT = 15.55;
/** A moment with the whole song in view, for a still picture. */
export const STILL = 14;

interface Request {
  text: string;
  answer: string;
  typedFrom: number;
  sent: number;
  lands: number;
}

const ADD_PARTS: Request = {
  text: "Add bass, drums and chords",
  answer: "Three parts that fit your guitar",
  typedFrom: 2,
  sent: 3.1,
  lands: 4,
};
const CHANGE_BARS: Request = {
  text: "Give these bars a drum break",
  answer: "Done. Everything else is the same.",
  typedFrom: 6.4,
  sent: 7.3,
  lands: 8,
};

/** `still` is the moment that shows the step without motion. */
export const FILM_STEPS = [
  { name: "Drop in a recording", from: 0, still: 1.5 },
  { name: "Ask for the parts", from: 1.6, still: 5 },
  { name: "Change only some bars", from: 5.2, still: STILL },
] as const;

export type FilmChat =
  | { kind: "empty" }
  | { kind: "typing"; text: string }
  | { kind: "composing" }
  | { kind: "answered"; text: string };

/** What React draws. It only differs between two moments when something happened. */
export interface FilmPicture {
  step: number;
  chat: FilmChat;
  hasParts: boolean;
  isChanged: boolean;
  /** The clips fade out before the film starts over. */
  isEnding: boolean;
}

function chatAt(request: Request | null, time: number): FilmChat {
  if (!request || time < request.typedFrom) return { kind: "empty" };
  if (time >= request.lands) return { kind: "answered", text: request.answer };
  if (time >= request.sent) return { kind: "composing" };
  // The whole text stands for a moment before it is sent.
  const typed = (time - request.typedFrom) / (request.sent - request.typedFrom - 0.25);
  return { kind: "typing", text: request.text.slice(0, Math.ceil(typed * request.text.length)) };
}

export function pictureAt(time: number): FilmPicture {
  const step = FILM_STEPS.findLastIndex(({ from }) => time >= from);
  return {
    step,
    chat: chatAt([null, ADD_PARTS, CHANGE_BARS][step] ?? null, time),
    hasParts: time >= ADD_PARTS.lands,
    isChanged: time >= CHANGE_BARS.lands,
    isEnding: time >= FADE_OUT,
  };
}

/** Time, zoom, the point it looks at (across from 0 to 1, down in pixels) and its tilt in degrees. */
const CAMERA = [
  [0, 1.9, 0.24, 70, 6],
  [1.35, 1.78, 0.25, 72, 4],
  [1.95, 1.66, 0.7, 312, -7],
  [3.1, 1.6, 0.7, 310, -5],
  [3.95, 1, 0.5, 176, 0],
  [5.1, 1.03, 0.5, 176, 0],
  [5.75, 1.62, 0.78, 100, -7],
  [6.3, 1.6, 0.78, 96, -6],
  [6.8, 1.62, 0.76, 262, -6],
  [10, 1.52, 0.75, 254, -4],
  [10.9, 1, 0.5, 176, 0],
  [FADE_OUT, 1.04, 0.5, 176, 0],
  [FILM_SECONDS, 1.9, 0.24, 70, 6],
] as const;

const DROP_X = 0.36;
const DROP_Y = 60;

/** Time, across the timeline from 0 to 1, down in pixels, and its opacity. */
const POINTER = [
  [0, 0.75, -40, 1],
  [0.85, DROP_X, DROP_Y, 1],
  [1.4, 0.37, 64, 1],
  [1.95, 0.5, 316, 1],
  [2.7, 0.5, 322, 1],
  [3.05, 0.925, 316, 1],
  [3.5, 0.9, 330, 0],
  [5.2, 0.4, 60, 0],
  [5.6, 0.5, 20, 1],
  [6.3, 0.99, 20, 1],
  [6.8, 0.97, 200, 1],
  [7.2, 0.925, 316, 1],
  [7.7, 0.9, 334, 0],
  [FILM_SECONDS, 0.75, -40, 0],
] as const;

const RANGE_DRAG = { from: 5.6, to: 6.3 };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The values between the two stops around a time, eased in and out. */
function between<Stop extends readonly number[]>(stops: readonly Stop[], time: number): number[] {
  const next = clamp(
    stops.findIndex(([at]) => at! >= time),
    1,
    stops.length - 1,
  );
  const from = stops[next - 1]!;
  const to = stops[next]!;
  const progress = clamp((time - from[0]!) / (to[0]! - from[0]!), 0, 1);
  const eased = progress < 0.5 ? 4 * progress ** 3 : 1 - (2 - 2 * progress) ** 3 / 2;
  return from.map((value, index) => value + (to[index]! - value) * eased);
}

interface Size {
  width: number;
  height: number;
}

/** Where the picture sits so that the camera sees its point, without looking past an edge. */
export function cameraAt(time: number, { width, height }: Size) {
  const [, zoom, lookX, lookY, tilt] = between(CAMERA, time) as [number, number, number, number, number];
  return {
    x: clamp(width / 2 - lookX * width * zoom, width - width * zoom, 0),
    y: clamp(height / 2 - lookY * zoom, height - height * zoom, 0),
    zoom,
    tilt,
  };
}

/** The playhead crosses the timeline once, as a CSS transform of something as wide as it. */
export const playheadAt = (time: number) => `translateX(${(time / FILM_SECONDS) * 100}%)`;

export function pointerAt(time: number) {
  const [, x, y, opacity] = between(POINTER, time) as [number, number, number, number];
  return { x, y, opacity };
}

/** How far the dragged recording still is from its place, or null once it was dropped. */
export function dragAt(time: number) {
  if (time >= DROP) return null;
  const { x, y } = pointerAt(time);
  return { x: x - DROP_X, y: y - DROP_Y, tilt: (DROP - time) * 2 };
}

/** How much of bars 5 to 8 is marked, from 0 to 1. The pointer draws it. */
export function rangeAt(time: number): number {
  if (time < RANGE_DRAG.from) return 0;
  if (time >= RANGE_DRAG.to) return 1;
  return clamp((pointerAt(time).x - 0.5) / 0.49, 0, 1);
}
