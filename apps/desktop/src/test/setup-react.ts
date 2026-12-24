import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

declare global {
  var __UI_SDK_STRICT__: boolean | undefined;
}
globalThis.__UI_SDK_STRICT__ = true;

const pointerCapture = new WeakMap<Element, number>();

if (typeof Element !== "undefined") {
  if (!Element.prototype.hasPointerCapture) {
    Element.prototype.hasPointerCapture = function hasPointerCapture(pointerId) {
      return pointerCapture.get(this) === pointerId;
    };
  }
  if (!Element.prototype.setPointerCapture) {
    Element.prototype.setPointerCapture = function setPointerCapture(pointerId) {
      pointerCapture.set(this, pointerId);
    };
  }
  if (!Element.prototype.releasePointerCapture) {
    Element.prototype.releasePointerCapture = function releasePointerCapture(
      pointerId,
    ) {
      if (pointerCapture.get(this) === pointerId) {
        pointerCapture.delete(this);
      }
    };
  }

  Element.prototype.getAnimations = () => [];
  Element.prototype.scrollIntoView = function scrollIntoView() {};
  Element.prototype.checkVisibility = () => true;
  Element.prototype.getClientRects = () => [] as unknown as DOMRectList;
}

if (typeof HTMLElement !== "undefined") {
  HTMLElement.prototype.showPopover = function showPopover() {};
  HTMLElement.prototype.hidePopover = function hidePopover() {};
}

if (typeof document !== "undefined") {
  document.elementFromPoint = () => null;
  document.elementsFromPoint = () => [];

  if (!document.head.querySelector("style[data-ui-sdk-jsdom-popover]")) {
    const style = document.createElement("style");
    style.setAttribute("data-ui-sdk-jsdom-popover", "");
    style.textContent = "[popover] { display: block !important }";
    document.head.append(style);
  }
}

globalThis.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
} as typeof ResizeObserver;

if (typeof globalThis.CSS === "undefined") {
  globalThis.CSS = { supports: () => false } as unknown as typeof CSS;
} else if (typeof globalThis.CSS.supports !== "function") {
  globalThis.CSS.supports = () => false;
}

if (typeof window !== "undefined") {
  window.matchMedia ??= () => new EventTarget() as MediaQueryList;
}

afterEach(() => {
  cleanup();
});
