/**
 * What Bombadil does in Composer's window, and what has to stay true whatever it did.
 * run.mjs starts it. Bombadil checks every exported rule and picks from every exported action.
 */

import { always } from "@antithesishq/bombadil";
import { actions, extract, weighted } from "@antithesishq/bombadil/browser";
import { clicks, hovers, inputs, waitOnce } from "@antithesishq/bombadil/browser/defaults/actions";
import type { Project } from "@composer/song";
import { createProjectFile, safeParseProjectFile } from "@composer/song/project-file";
import type { ProjectContentSnapshot } from "../../src/renderer/hooks/project-store-subscription";

export {
  noConsoleErrors,
  noUncaughtExceptions,
  noUnhandledPromiseRejections,
} from "@antithesishq/bombadil/browser/defaults/properties";

/** Far above any normal window, and far below one that stutters. */
const MAX_ELEMENTS = 8000;

type Fiber = {
  child: Fiber | null;
  sibling: Fiber | null;
  memoizedProps: { value?: { getContentSnapshot?: () => ProjectContentSnapshot } } | null;
};

/**
 * Reads the song from React, because the window only draws the clips near the visible part.
 * It is the value of the provider in useProjectStore.tsx.
 */
function readContent(document: Document): ProjectContentSnapshot {
  const root = document.getElementById("root") as unknown as Record<string, Fiber>;
  const key = Object.keys(root).find((name) => name.startsWith("__reactContainer$"));
  const waiting = key ? [root[key]] : [];
  for (let fiber = waiting.pop(); fiber; fiber = waiting.pop()) {
    const read = fiber.memoizedProps?.value?.getContentSnapshot;
    if (read) return read();
    if (fiber.sibling) waiting.push(fiber.sibling);
    if (fiber.child) waiting.push(fiber.child);
  }
  throw new Error("The song's provider is not in the window.");
}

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

const history = extract(({ document }) => {
  const { store } = readContent(document);
  return {
    song: describeSong(store.committed),
    revision: store.contentRevision,
    isNewlyOpened: store.contentRevision === 0 && store.future.length === 0,
  };
});

const problemsInFile = extract(({ document }) => {
  const result = safeParseProjectFile(createProjectFile(readContent(document).store.committed));
  return result.success ? [] : result.error.issues.map(({ path, message }) => `${path.join(".")}: ${message}`);
});

const elementCount = extract(({ document }) => document.querySelectorAll("*").length);

const showsEditor = extract(
  ({ document }) => document.querySelector('[role="region"][aria-label="Arrangement"]') !== null,
);

export const editorStaysOnScreen = always(() => showsEditor.current);

export const windowStaysLight = always(() => elementCount.current <= MAX_ELEMENTS);

export const songCanBeSavedAndOpened = always(() => problemsInFile.current.length === 0);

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
  /Ask Composer|Send|Dictate|Add a layer|Generate|Lyria|Splice|Sign|Account|API key|Export|Import|Choose a file|Sample Folder|About/i;

const HISTORY = /^(Undo|Redo)$/;

type ClickAction = { Click: { fingerprint: { accessibleName: string | null; textContent: string | null } } };

const nameOf = (action: unknown) => {
  const { accessibleName, textContent } = (action as ClickAction).Click.fingerprint;
  return `${accessibleName ?? textContent ?? ""}`;
};

const undoAndRedo = clicks.filter((action) => HISTORY.test(nameOf(action)));
const otherClicks = clicks.filter((action) => {
  const name = nameOf(action);
  return !HISTORY.test(name) && !LEAVES_THE_WINDOW.test(name);
});

/** Where a clip can be moved, or resized at its edge. */
const grips = extract(({ document }) => {
  const lanes = document.querySelector(".editor-clip-scroll-wrap")?.getBoundingClientRect();
  if (!lanes) return [];
  return [...document.querySelectorAll(".editor-clip, .editor-clip-edge-handle")]
    .map((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x: x + Math.min(width / 2, 40), y: y + height / 2 };
    })
    .filter(({ x, y }) => x > lanes.left && x < lanes.right && y > lanes.top && y < lanes.bottom);
});

/** From less than a grid step to a few bars, back past a clip's start, and to another track. */
const DISTANCES = [
  { x: 5, y: 0 },
  { x: 96, y: 0 },
  { x: 300, y: 60 },
  { x: -40, y: 0 },
  { x: -260, y: 0 },
  { x: 0, y: -60 },
];

const drags = actions(() =>
  grips.current.flatMap((from) =>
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

const CLIP = {
  testId: null,
  id: null,
  role: "button",
  accessibleName: "Clip",
  tag: "div",
  href: null,
  nameAttr: null,
  placeholder: null,
  inputType: null,
  textContent: null,
  structuralPath: null,
};

const doubleClicks = actions(() =>
  grips.current.map((point) => ({ DoubleClick: { fingerprint: CLIP, point } })),
);

const isTyping = extract(({ document }) => {
  const focused = document.activeElement;
  return focused?.tagName === "TEXTAREA" || (focused?.tagName === "INPUT" && focused.getAttribute("type") !== "range");
});

const plain = (code: number) => ({ PressKey: { code } });
const withControl = (letter: string) => ({ PressKey: { code: letter.charCodeAt(0), ctrl: true } });

const shortcuts = actions(() => [
  ...[" ", "C", "K", "R", "S"].map((key) => plain(key.charCodeAt(0))),
  // Enter, Escape, the arrows and Delete.
  ...[13, 27, 37, 38, 39, 40, 46].map(plain),
  // Select all, copy, duplicate, split, paste and cut.
  ...["A", "C", "D", "E", "V", "X"].map(withControl),
  // Opens the menu of what has the focus.
  { PressKey: { code: 121, shift: true } },
]).when(() => !isTyping.current);

export const everything = weighted([
  [8, otherClicks],
  [6, undoAndRedo],
  [6, drags],
  [6, shortcuts],
  [3, inputs],
  [2, doubleClicks],
  [1, hovers],
  [1, waitOnce],
]);
