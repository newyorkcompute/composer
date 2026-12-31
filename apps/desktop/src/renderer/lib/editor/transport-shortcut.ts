export interface TransportDomNode {
  tagName: string;
  isContentEditable: boolean;
  role: string | null;
  parent: TransportDomNode | null;
}

const INTERACTIVE_ROLES = new Set([
  "button",
  "link",
  "checkbox",
  "radio",
  "switch",
  "menuitem",
  "tab",
  "combobox",
  "listbox",
  "option",
  "separator",
]);

/** A volume fader keeps focus in a range input, which has no use for Space. Dialogs keep their keys. */
function isFader(element: Element): boolean {
  return (
    element.matches("input[type=range]") && !element.closest("[role=dialog], [role=alertdialog]")
  );
}

export function domElementToTransportNode(
  element: Element | null,
): TransportDomNode | null {
  if (!element) return null;
  const htmlElement = element instanceof HTMLElement ? element : null;
  return {
    tagName: element.tagName,
    isContentEditable: htmlElement?.isContentEditable ?? false,
    role: element.getAttribute("role") ?? (isFader(element) ? "slider" : null),
    parent: domElementToTransportNode(element.parentElement),
  };
}

export function isTransportBlockedTarget(
  target: TransportDomNode | null,
): boolean {
  let current = target;
  while (current) {
    const tag = current.tagName.toLowerCase();
    const role = current.role?.toLowerCase() ?? null;

    if (role === "slider") return false;
    if (tag === "input" || tag === "textarea" || tag === "select") return true;
    if (current.isContentEditable) return true;

    if (tag === "button" || tag === "a") return true;
    if (role && INTERACTIVE_ROLES.has(role)) return true;

    current = current.parent;
  }
  return false;
}

export type TransportAction =
  | "toggle-playback"
  | "go-to-start"
  | "record"
  | "toggle-cycle"
  | "cycle-selection"
  | "toggle-metronome"
  | "toggle-mixer";

type TransportKey = Pick<
  KeyboardEvent,
  "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "repeat"
>;

/** Space and Return, which a focused button takes for itself. */
export function transportActionForPressKey(event: TransportKey): TransportAction | null {
  if (event.repeat) return null;
  if (event.key === " " || event.key === "Spacebar") return "toggle-playback";
  const isPlain = !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
  return event.key === "Enter" && isPlain ? "go-to-start" : null;
}

const LETTER_ACTIONS = new Map<string, TransportAction>([
  ["r", "record"],
  ["c", "toggle-cycle"],
  ["k", "toggle-metronome"],
  ["x", "toggle-mixer"],
]);

/** The letters that Logic uses, and Ableton's Command+L. */
export function transportActionForLetter(event: TransportKey): TransportAction | null {
  if (event.repeat || event.altKey || event.shiftKey) return null;
  const letter = event.key.toLowerCase();
  if (event.metaKey || event.ctrlKey) return letter === "l" ? "cycle-selection" : null;
  return LETTER_ACTIONS.get(letter) ?? null;
}
