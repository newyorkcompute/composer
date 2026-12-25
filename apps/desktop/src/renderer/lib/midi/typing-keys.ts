import { IS_MAC } from "@/lib/editor/is-mac";
import { shortcutLabel } from "@/lib/editor/shortcut-list";

export const KEYBOARD_SHORTCUT_LABEL = shortcutLabel("mod+K", IS_MAC);

/** The letters that play notes, a semitone apart from C, as in Logic's Musical Typing. */
const NOTE_LETTERS = ["A", "W", "S", "E", "D", "F", "T", "G", "Y", "H", "U", "J", "K", "O", "L", "P", ";", "'"];

/** By physical key, so the piano shape survives other keyboard layouts. */
const CODES: Record<string, string> = { ";": "Semicolon", "'": "Quote" };
const SEMITONE_BY_CODE = new Map(
  NOTE_LETTERS.map((letter, semitone) => [CODES[letter] ?? `Key${letter}`, semitone]),
);

export type TypingAction =
  | { type: "note"; semitone: number }
  | { type: "octave" | "velocity"; steps: 1 | -1 };

const CONTROLS = new Map<string, TypingAction>([
  ["KeyZ", { type: "octave", steps: -1 }],
  ["KeyX", { type: "octave", steps: 1 }],
  ["KeyC", { type: "velocity", steps: -1 }],
  ["KeyV", { type: "velocity", steps: 1 }],
]);

export function typingActionForCode(code: string): TypingAction | null {
  const semitone = SEMITONE_BY_CODE.get(code);
  return semitone === undefined ? (CONTROLS.get(code) ?? null) : { type: "note", semitone };
}

export function letterForSemitone(semitone: number): string | undefined {
  return NOTE_LETTERS[semitone];
}

const TAKES_LETTERS = [
  "input:not([type=range]):not([type=checkbox]):not([type=radio])",
  "textarea",
  "select",
  "[contenteditable]:not([contenteditable=false])",
  "[role=menu]",
  "[role=listbox]",
  "[role=dialog]",
  "[role=alertdialog]",
].join(", ");

/** Whether letters typed here mean something else, like text or a menu choice. */
export function takesLetters(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(TAKES_LETTERS) !== null;
}
