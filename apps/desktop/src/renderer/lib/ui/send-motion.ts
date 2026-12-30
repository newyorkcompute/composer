/** The words in the message box, where they start and when they were sent. */
export interface TypedText {
  words: string;
  left: number;
  top: number;
  sentAt: number;
}

/** A message that waited longer in line no longer comes from the box. */
const MAX_WAIT_MS = 1000;

export function measureTypedText(box: HTMLTextAreaElement | null): TypedText | null {
  const words = box?.value.trim();
  if (!box || !words) return null;
  return { words, ...textStart(box), sentAt: performance.now() };
}

/**
 * Remembers where the messages before this one are. Call the result once the log has scrolled,
 * and they glide from there to their new places.
 */
export function glideFrom(item: HTMLElement): () => void {
  const neighbor = item.previousElementSibling;
  const oldTop = neighbor?.getBoundingClientRect().top;
  return () => {
    if (!neighbor || oldTop === undefined || !canMove()) return;
    const distance = oldTop - neighbor.getBoundingClientRect().top;
    if (Math.abs(distance) < 1) return;
    // The rest are too far up to be seen on the way.
    let room = item.parentElement?.parentElement?.clientHeight ?? 0;
    for (let row: Element | null = neighbor; row && room > 0; row = row.previousElementSibling) {
      room -= row.getBoundingClientRect().height;
      if (row instanceof HTMLElement) glideRow(row, distance);
    }
  };
}

function glideRow(row: HTMLElement, distance: number): void {
  // The scroller measures the rows meanwhile, so only what is in them may move.
  const content = row.firstElementChild;
  if (!content) return;
  // A row that is not drawn in full cuts off what moves out of it.
  row.style.contentVisibility = "visible";
  const restore = () => {
    row.style.contentVisibility = "";
  };
  content.animate({ translate: [`0 ${distance}px`, "0 0"] }, travel(content)).finished.then(restore, restore);
}

/** Lifts the words out of the message box and into their bubble. With reduced motion, they fade in. */
export function flyToBubble(item: HTMLElement, from: TypedText | null): void {
  if (!canMove()) {
    item.firstElementChild?.animate({ opacity: [0, 1] }, timing(item, "--motion-ui"));
    return;
  }
  const bubble = item.querySelector<HTMLElement>('[data-slot="bubble"]');
  const panel = item.closest<HTMLElement>(".editor-chat-panel");
  if (!bubble || !panel || !from) return;
  // The box may hold a newer message by now, which waits in line behind this one.
  if (from.words !== bubble.textContent.trim()) return;
  if (performance.now() - from.sentAt > MAX_WAIT_MS) return;

  const place = bubble.getBoundingClientRect();
  const frame = panel.getBoundingClientRect();
  // A copy, because the log cuts off what is outside it.
  const copy = bubble.cloneNode(true) as HTMLElement;
  copy.classList.add("editor-chat-flight");
  copy.ariaHidden = "true";
  copy.style.left = `${place.left - frame.left}px`;
  copy.style.top = `${place.top - frame.top}px`;
  // Rounded up, or the last word can wrap.
  copy.style.width = `${Math.ceil(place.width)}px`;
  panel.append(copy);

  const content = copy.firstElementChild ?? copy;
  const words = textStart(content);
  const flying = travel(copy);
  bubble.animate({ opacity: [0, 0] }, flying);
  item
    .querySelector('[data-slot="message-footer"]')
    ?.animate({ opacity: [0, 0, 1] }, flying);
  content.animate({ backgroundColor: ["transparent", getComputedStyle(content).backgroundColor] }, flying);
  const flight = copy.animate(
    { translate: [`${from.left - words.left}px ${from.top - words.top}px`, "0 0"] },
    flying,
  );
  const land = () => copy.remove();
  flight.finished.then(land, land);
}

function textStart(element: Element): { left: number; top: number } {
  const { left, top } = element.getBoundingClientRect();
  const { paddingLeft, paddingTop, borderLeftWidth, borderTopWidth } = getComputedStyle(element);
  return {
    left: left + parseFloat(borderLeftWidth) + parseFloat(paddingLeft),
    top: top + parseFloat(borderTopWidth) + parseFloat(paddingTop) - element.scrollTop,
  };
}

const travel = (element: Element) => timing(element, "--motion-travel");

function timing(element: Element, token: string): KeyframeAnimationOptions {
  const styles = getComputedStyle(element);
  return {
    duration: toMilliseconds(styles.getPropertyValue(token)),
    easing: styles.getPropertyValue("--ease-drawer").trim(),
  };
}

/** A production build writes "360ms" as ".36s". */
export function toMilliseconds(time: string): number {
  const value = parseFloat(time);
  return time.trim().endsWith("ms") ? value : value * 1000;
}

function canMove(): boolean {
  return !matchMedia("(prefers-reduced-motion: reduce)").matches;
}
