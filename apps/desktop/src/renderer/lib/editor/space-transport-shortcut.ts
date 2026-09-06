export interface SpaceTransportDomNode {
  tagName: string;
  isContentEditable: boolean;
  role: string | null;
  parent: SpaceTransportDomNode | null;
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

export function domElementToSpaceTransportNode(
  element: Element | null,
): SpaceTransportDomNode | null {
  if (!element) return null;
  const htmlElement = element instanceof HTMLElement ? element : null;
  return {
    tagName: element.tagName,
    isContentEditable: htmlElement?.isContentEditable ?? false,
    role: element.getAttribute("role"),
    parent: domElementToSpaceTransportNode(element.parentElement),
  };
}

export function isSpaceTransportBlockedTarget(
  target: SpaceTransportDomNode | null,
): boolean {
  let current = target;
  while (current) {
    const tag = current.tagName.toLowerCase();

    if (tag === "input" || tag === "textarea" || tag === "select") return true;
    if (current.isContentEditable) return true;

    const role = current.role?.toLowerCase() ?? null;
    if (role === "slider") return false;

    if (tag === "button" || tag === "a") return true;
    if (role && INTERACTIVE_ROLES.has(role)) return true;

    current = current.parent;
  }
  return false;
}

export function shouldHandleSpaceTransportKey(input: {
  key: string;
  repeat: boolean;
  target: SpaceTransportDomNode | null;
}): boolean {
  if (input.key !== " " && input.key !== "Spacebar") return false;
  if (input.repeat) return false;
  if (isSpaceTransportBlockedTarget(input.target)) return false;
  return true;
}

export function shouldHandleRecordShortcutKey(input: {
  key: string;
  repeat: boolean;
  target: SpaceTransportDomNode | null;
}): boolean {
  if (input.key !== "r" && input.key !== "R") return false;
  if (input.repeat) return false;
  if (input.key.length === 1 && input.key !== input.key.toLowerCase()) {
    return false;
  }
  if (isSpaceTransportBlockedTarget(input.target)) return false;
  return true;
}
