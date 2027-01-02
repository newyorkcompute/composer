/**
 * What Bombadil does in Composer's window, and what has to stay true whatever it did.
 * run.mjs starts it. Bombadil checks every exported rule and picks from every exported action.
 */

import { always, eventually } from "@antithesishq/bombadil";
import { actions, extract, getFingerprint, registerCustomAction, weighted } from "@antithesishq/bombadil/browser";
import { clicks, hovers, inputs, waitOnce } from "@antithesishq/bombadil/browser/defaults/actions";
import type { Fingerprint } from "@antithesishq/bombadil/browser";
import type { AudioClip, MidiClip, Project } from "@composer/song";
import { createProjectFile, safeParseProjectFile } from "@composer/song/project-file";
import { readContent } from "./read-content";

export {
  noConsoleErrors,
  noUncaughtExceptions,
  noUnhandledPromiseRejections,
} from "@antithesishq/bombadil/browser/defaults/properties";

/** Far above any normal window, and far below one that stutters. */
const MAX_ELEMENTS = 8000;

/**
 * What an edit can change. The rest is how the song is shown or saved: the store changes it without
 * a new revision, and keeps a removed take's file for Undo.
 */
function describeSong({ groups, ...project }: Project) {
  return JSON.stringify({
    ...project,
    groups: groups.map((group) => ({ ...group, collapsed: undefined })),
    name: undefined,
    selection: undefined,
    removedTakeAssets: undefined,
  });
}

/** A field that is missing counts the same as an undefined one, as it does in a file. */
function firstDifference(before: unknown, after: unknown, path: string): string | null {
  if (Object.is(before, after)) return null;
  if (typeof before !== "object" || typeof after !== "object" || !before || !after) {
    return `${path}: ${JSON.stringify(before)} became ${JSON.stringify(after)}`;
  }
  const values = { before: before as Record<string, unknown>, after: after as Record<string, unknown> };
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const difference = firstDifference(values.before[key], values.after[key], `${path}.${key}`);
    if (difference) return difference;
  }
  return null;
}

const history = extract(({ document }) => {
  const { store } = readContent(document);
  return {
    song: describeSong(store.committed),
    revision: store.contentRevision,
    isNewlyOpened: store.contentRevision === 0 && store.future.length === 0,
  };
});

type Checked = { song: Project; problems: string[]; change: string | null };

/** What goes wrong when the song is saved and opened again. A large song takes a while, so once. */
const savedAndOpened = extract(({ document, window }) => {
  const { committed: song } = readContent(document).store;
  const page = window as Window & { lastChecked?: Checked };
  if (page.lastChecked?.song !== song) {
    const { success, data, error } = safeParseProjectFile(createProjectFile(song));
    page.lastChecked = {
      song,
      problems: success ? [] : error.issues.map(({ path, message }) => `${path.join(".")}: ${message}`),
      change: success ? firstDifference(song, data.project, "song") : null,
    };
  }
  const { problems, change } = page.lastChecked;
  return { problems, change };
});

const missingFromSong = extract(({ document }) => {
  const { store, selection } = readContent(document);
  const { tracks } = store.committed;
  const clips = tracks.flatMap((track): readonly (AudioClip | MidiClip)[] => track.clips);
  const notes = clips.flatMap((clip) => ("notes" in clip ? clip.notes : []));
  const existing = new Set([...tracks, ...clips, ...notes].map(({ id }): string => id));
  return [...selection.trackIds, ...selection.clipIds, ...selection.noteIds].filter((id) => !existing.has(id));
});

/**
 * Recording without a keyboard, stopping while a recording starts or right after, undoing a track
 * while it still loads a sound that was dropped on it, or removing a clip while its stems are made.
 */
const EXPECTED_ERRORS =
  /^(No MIDI keyboard found|Playback stopped before recording began|The recording was too short to keep|"Beep\.wav" was not loaded, because its track is gone or locked|The clip was deleted or got other audio while its stems)/;

const errorMessages = extract(({ document }) =>
  [
    ...document.querySelectorAll(
      '[data-slot="toast"][data-type="error"], .editor-transport-status-error, .editor-browser-error, .editor-device-warning',
    ),
  ]
    .map((element) => element.textContent ?? "")
    .filter((message) => !EXPECTED_ERRORS.test(message)),
);

const leftDragging = extract(
  ({ document }) => document.querySelectorAll(".is-dragging, .is-drag-source, .is-drop-target").length,
);

const elementCount = extract(({ document }) => document.querySelectorAll("*").length);

const showsEditor = extract(
  ({ document }) => document.querySelector('[role="region"][aria-label="Arrangement"]') !== null,
);

export const editorStaysOnScreen = always(() => showsEditor.current);

/** Opening a saved song must not change it. */
export const savingKeepsTheSong = always(() => savedAndOpened.current.change === null);

/** Commands act on the selection, so it can't hold what is no longer there. */
export const selectionExists = always(() => missingFromSong.current.length === 0);

/** Nothing that these actions do should fail. */
export const showsNoErrors = always(() => errorMessages.current.length === 0);

/** Each action lets go of the mouse, so nothing can still hang from it. */
export const dragsEnd = always(() => leftDragging.current === 0);

/** Null while the song is stopped. */
const playingAt = extract(({ document }) =>
  document.querySelector('button[aria-label="Stop"]')
    ? (document.querySelector(".editor-ruler-interactive")?.getAttribute("aria-valuenow") ?? "")
    : null,
);

/** A recording first counts in for a bar, which takes 18 seconds at 20 BPM in 12/8. */
export const playbackMovesOn = always(() => {
  const before = playingAt.current;
  return before === null || eventually(() => playingAt.current !== before).within(25, "seconds");
});

export const windowStaysLight = always(() => elementCount.current <= MAX_ELEMENTS);

export const songCanBeSavedAndOpened = always(() => savedAndOpened.current.problems.length === 0);

const songsByRevision = new Map<number, string>();

/** Undo and Redo go back to an earlier revision, so this covers any number of steps. */
export const undoAndRedoBringBackTheSameSong = always(() => {
  const { song, revision, isNewlyOpened } = history.current;
  if (isNewlyOpened) songsByRevision.clear();
  const before = songsByRevision.get(revision) ?? song;
  songsByRevision.set(revision, song);
  return song === before;
});

/**
 * Left alone, so that a run stays on this computer and is never stuck behind a dialog of the
 * operating system: the chat, AI music, signing in, and choosing or saving a file.
 */
const LEAVES_THE_WINDOW =
  /AI Chat|Profile menu|Send|Dictate|Add a layer|Generate|Describe|Lyria|Splice|Sign (in|up|out)|Account|API key|Export|Import|Load|Replace|Choose a file|Sample Folder|About/i;

const HISTORY = /^(Undo|Redo)$/;

/**
 * Left alone too. One long clip becomes hundreds, which Composer handles, but Bombadil looks at
 * everything in the window at every step, and gives up when that takes too long.
 */
const FILLS_THE_WINDOW = /^Slice every/;

type ClickAction = { Click: { point: { x: number; y: number }; fingerprint: { role: string | null; accessibleName: string | null; textContent: string | null } } };

const nameOf = (action: unknown) => {
  const { accessibleName, textContent } = (action as ClickAction).Click.fingerprint;
  return `${accessibleName ?? textContent ?? ""}`;
};

const undoAndRedo = clicks.filter((action) => HISTORY.test(nameOf(action)));
const otherClicks = clicks.filter((action) => {
  const name = nameOf(action);
  return ![HISTORY, LEAVES_THE_WINDOW, FILLS_THE_WINDOW].some((left) => left.test(name));
});

/** An open menu has few of the window's many buttons, and is gone after the next click. */
const menuClicks = otherClicks.filter((action) =>
  /^(menuitem|option)/.test((action as ClickAction).Click.fingerprint.role ?? ""),
);

const areaOf = (selector: string) =>
  extract(({ document }) =>
    [...document.querySelectorAll(selector)].map((element) => {
      const { left, top, right, bottom } = element.getBoundingClientRect();
      return { left, top, right, bottom };
    }),
  );

type Areas = ReturnType<typeof areaOf>;

const clicksIn = (areas: Areas) =>
  otherClicks.filter((action) => {
    const { x, y } = (action as ClickAction).Click.point;
    return areas.current.some(
      ({ left, top, right, bottom }) => x > left && x < right && y > top && y < bottom,
    );
  });

/** Controls that show only once something is open or selected, such as Arpeggiate. */
const popoverClicks = clicksIn(areaOf('[role="dialog"]'));
const toolClicks = clicksIn(areaOf(".editor-piano-roll-header, .editor-device, .editor-audio-editor"));

/** What can be moved or resized by dragging it. Each kind gets the same share of the drags. */
const GRIPS = {
  clips: ".editor-clip, .editor-clip-edge-handle, .editor-clip-trim-handle",
  fades: ".editor-clip-fade-handle",
  sections: ".editor-section-chip, .editor-section-resize-handle",
  cycle: ".editor-cycle-body, .editor-cycle-handle",
  notes: ".editor-note",
  automation: ".editor-automation-point",
  velocities: ".editor-velocity-bar",
};

/** Empty room on which a click, a double-click or a drag also does something. */
const SURFACES =
  ".editor-clip-scroll-wrap, .editor-piano-roll-grid-scroll, .editor-ruler-interactive, .editor-automation-lane";
const PARTS = [0.1, 0.3, 0.5, 0.7, 0.9];

type Point = { x: number; y: number };
/** Bombadil looks for the control again by its fingerprint when it repeats a run. */
type Spot = { point: Point; fingerprint: Fingerprint };

const isInWindow = (window: Window, { x, y }: Point) =>
  x > 0 && y > 0 && x < window.innerWidth && y < window.innerHeight;

/** A song can have hundreds of clips and notes. Some of each are enough to pick from. */
const MAX_SPOTS = 30;

function someOf<Item>(items: readonly Item[]): Item[] {
  const step = Math.max(1, items.length / MAX_SPOTS);
  return Array.from({ length: Math.min(items.length, MAX_SPOTS) }, (_, index) => items[Math.floor(index * step)]!);
}

/** Only what a mouse can reach: scrolled away or covered by a menu doesn't count. */
const grips = extract(({ document, window }) =>
  Object.values(GRIPS).map((selector) =>
    someOf([...document.querySelectorAll(selector)])
      .map((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return { element, point: { x: x + Math.min(width / 2, 40), y: y + height / 2 } };
      })
      .filter(
        ({ element, point }) =>
          isInWindow(window, point) && element.contains(document.elementFromPoint(point.x, point.y)),
      )
      .map(({ element, point }): Spot => ({ point, fingerprint: getFingerprint(element) })),
  ),
);

const surfaces = extract(({ document, window }) =>
  someOf([...document.querySelectorAll(SURFACES)]).flatMap((element) => {
    const { left, top, right, bottom } = element.getBoundingClientRect();
    const width = Math.min(right, window.innerWidth) - Math.max(left, 0);
    const height = Math.min(bottom, window.innerHeight) - Math.max(top, 0);
    return PARTS.flatMap((across) =>
      PARTS.map((down) => ({
        x: Math.max(left, 0) + width * across,
        y: Math.max(top, 0) + height * down,
      })),
    )
      .filter(
        (point) =>
          isInWindow(window, point) && element.contains(document.elementFromPoint(point.x, point.y)),
      )
      .map((point): Spot => ({ point, fingerprint: getFingerprint(element) }));
  }),
);

/** From less than a grid step to a few bars, back past a clip's start, and to another track. */
const DISTANCES = [
  { x: 5, y: 0 },
  { x: 96, y: 0 },
  { x: 300, y: 60 },
  { x: -40, y: 0 },
  { x: -260, y: 0 },
  { x: 0, y: -60 },
];

const dragsFrom = (spots: () => Spot[]) =>
  actions(() =>
    spots().flatMap(({ point: from }) =>
      DISTANCES.map(({ x, y }) => ({
        MouseDrag: {
          from,
          // Bombadil refuses to leave the window.
          to: { x: Math.max(0, from.x + x), y: Math.max(0, from.y + y) },
          steps: 6,
          delayMillis: 5,
        },
      })),
    ),
  );

const drags = weighted([
  ...Object.keys(GRIPS).map((_, kind): [number, ReturnType<typeof dragsFrom>] => [
    kind === 0 ? 4 : 1,
    dragsFrom(() => grips.current[kind]),
  ]),
  [2, dragsFrom(() => surfaces.current)],
]);

const doubleClicks = actions(() =>
  [...grips.current.flat(), ...surfaces.current].map((spot) => ({ DoubleClick: spot })),
);

const surfaceClicks = actions(() => surfaces.current.map((spot) => ({ Click: spot })));

/** Bombadil has no right-click of its own. */
const rightClick = registerCustomAction("RightClick", async (document, _window, x: number, y: number) => {
  document
    .elementFromPoint(x, y)
    ?.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: x, clientY: y }),
    );
});

const trackHeaders = extract(({ document, window }) =>
  [...document.querySelectorAll(".editor-track-header")]
    .map((element) => {
      const { x, y } = element.getBoundingClientRect();
      return { x: x + 12, y: y + 12 };
    })
    .filter((spot) => isInWindow(window, spot)),
);

const rightClicks = actions(() =>
  [...[...grips.current.flat(), ...surfaces.current].map(({ point }) => point), ...trackHeaders.current].map(
    ({ x, y }) => rightClick(x, y),
  ),
);

/** Drops a short beep, as from the desktop. On keys, pads and track names it becomes their sound. */
const dropSound = registerCustomAction("DropSound", async (document, window, x: number, y: number) => {
  const rate = 8000;
  const wav = new DataView(new ArrayBuffer(44 + rate * 2));
  const write = (at: number, text: string) =>
    [...text].forEach((letter, index) => wav.setUint8(at + index, letter.charCodeAt(0)));
  write(0, "RIFF");
  wav.setUint32(4, 36 + rate * 2, true);
  write(8, "WAVEfmt ");
  wav.setUint32(16, 16, true);
  wav.setUint16(20, 1, true);
  wav.setUint16(22, 1, true);
  wav.setUint32(24, rate, true);
  wav.setUint32(28, rate * 2, true);
  wav.setUint16(32, 2, true);
  wav.setUint16(34, 16, true);
  write(36, "data");
  wav.setUint32(40, rate * 2, true);
  for (let frame = 0; frame < rate; frame += 1) {
    wav.setInt16(44 + frame * 2, Math.sin(frame / 3) * 9000 * (1 - frame / rate), true);
  }
  const dataTransfer = new DataTransfer();
  dataTransfer.items.add(new File([wav], "Beep.wav", { type: "audio/wav" }));
  const target = document.elementFromPoint(x, y);
  for (const type of ["dragenter", "dragover", "drop"]) {
    target?.dispatchEvent(
      new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer, clientX: x, clientY: y }),
    );
  }
});

const soundTargets = extract(({ document, window }) =>
  [...document.querySelectorAll(".editor-sample-row, .editor-piano-key, .editor-track-header")]
    .map((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x: x + Math.min(width / 2, 30), y: y + height / 2 };
    })
    .filter((spot) => isInWindow(window, spot)),
);

const soundDrops = actions(() => soundTargets.current.map(({ x, y }) => dropSound(x, y)));

const isTyping = extract(({ document }) => {
  const focused = document.activeElement;
  return focused?.tagName === "TEXTAREA" || (focused?.tagName === "INPUT" && focused.getAttribute("type") !== "range");
});

const plain = (code: number) => ({ PressKey: { code } });
const withControl = (letter: string) => ({ PressKey: { code: letter.charCodeAt(0), ctrl: true } });

const shortcuts = actions(() => [
  ...[" ", "A", "C", "K", "M", "R", "S"].map((key) => plain(key.charCodeAt(0))),
  // Enter, Escape, the arrows and Delete.
  ...[13, 27, 37, 38, 39, 40, 46].map(plain),
  // Select all, copy, duplicate, split, join, cycle, paste and cut.
  ...["A", "C", "D", "E", "J", "L", "V", "X"].map(withControl),
  // Opens the menu of what has the focus.
  { PressKey: { code: 121, shift: true } },
]).when(() => !isTyping.current);

export const everything = weighted([
  [8, otherClicks],
  [6, undoAndRedo],
  [6, drags],
  [6, shortcuts],
  [3, inputs],
  [30, menuClicks],
  [10, popoverClicks],
  [12, toolClicks],
  [2, surfaceClicks],
  [3, rightClicks],
  [1, soundDrops],
  [2, doubleClicks],
  [1, hovers],
  [1, waitOnce],
]);
