// What ui-sdk and our own motion need from a browser and jsdom lacks. Import it in tests that render controls.
declare global {
  var __UI_SDK_STRICT__: boolean | undefined;
}
globalThis.__UI_SDK_STRICT__ = true;

const pointerCapture = new WeakMap<Element, number>();

if (typeof Element !== "undefined") {
  // jsdom's own versions throw for the pointers of made-up events, because it
  // knows only the pointers it has seen go down.
  Element.prototype.hasPointerCapture = function hasPointerCapture(pointerId) {
    return pointerCapture.get(this) === pointerId;
  };
  Element.prototype.setPointerCapture = function setPointerCapture(pointerId) {
    pointerCapture.set(this, pointerId);
  };
  Element.prototype.releasePointerCapture = function releasePointerCapture(pointerId) {
    if (pointerCapture.get(this) === pointerId) pointerCapture.delete(this);
  };

  Element.prototype.getAnimations = () => [];
  Element.prototype.animate = () => ({ finished: Promise.resolve() }) as unknown as Animation;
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

/** Everything is in view, as nothing has a place on the page. */
globalThis.IntersectionObserver = class IntersectionObserver {
  constructor(private onChange: IntersectionObserverCallback) {}
  observe(target: Element) {
    const entry = { target, isIntersecting: true } as unknown as IntersectionObserverEntry;
    queueMicrotask(() => this.onChange([entry], this as unknown as globalThis.IntersectionObserver));
  }
  unobserve() {}
  disconnect() {}
} as unknown as typeof IntersectionObserver;

if (typeof globalThis.CSS === "undefined") {
  globalThis.CSS = { supports: () => false } as unknown as typeof CSS;
} else if (typeof globalThis.CSS.supports !== "function") {
  globalThis.CSS.supports = () => false;
}

if (typeof window !== "undefined") {
  window.matchMedia ??= () => new EventTarget() as MediaQueryList;
}

export {};
