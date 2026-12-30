/**
 * What a sighted person needs that axe and Lighthouse don't look at: popups that stay
 * inside the window, text fields with an edge, and a visible sign of keyboard focus.
 */

/** WCAG 1.4.11, for the parts of a control that show what it is. */
const MIN_EDGE_CONTRAST = 3;

const HOLD_STILL = `
  *, *::before, *::after { transition: none !important; animation: none !important; }
  * { caret-color: transparent !important; }
  [role="tooltip"], [data-slot^="tooltip"] { visibility: hidden !important; }
`;

/** Menus, popovers and dialogs of which a part is past the edge of the window. */
function findCutOffPopups() {
  return [...document.querySelectorAll("[popover], dialog[open], [role=dialog], [role=menu]")]
    .filter((popup) => popup.checkVisibility({ visibilityProperty: true }))
    .flatMap((popup) => {
      const { bottom, left, right, top } = popup.getBoundingClientRect();
      const past = Math.max(-top, -left, bottom - innerHeight, right - innerWidth);
      if (past <= 1) return [];
      const name = popup.getAttribute("aria-label") ?? popup.className.split(" ")[0];
      return [`popup-in-window: ${popup.role ?? popup.localName} "${name}" is cut off by ${Math.round(past)}px`];
    });
}

/** Text fields whose edge and fill both blend into what is around them. */
async function findFaintFields(screenshot, minContrast) {
  const bytes = Uint8Array.from(atob(screenshot), (char) => char.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
  context.drawImage(bitmap, 0, 0);
  const scale = bitmap.width / innerWidth;
  const luminance = (x, y) => {
    const { data } = context.getImageData(Math.round(x * scale), Math.round(y * scale), 1, 1);
    const [r, g, b] = Array.from(data.slice(0, 3), (channel) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  const modal = document.querySelector(":modal, [aria-modal='true']");
  const fields = (modal ?? document).querySelectorAll(
    "input:not([type]), input:is([type=text], [type=number], [type=search], [type=password], [type=email]), textarea, [role=combobox]",
  );

  return [...fields].flatMap((field) => {
    if (field.matches(":disabled, [data-disabled]")) return [];
    if (!field.checkVisibility({ opacityProperty: true })) return [];
    // A field can leave its edge to the box around it.
    const hasEdge = (element) => Number.parseFloat(getComputedStyle(element).borderBottomWidth) > 0;
    let box = field;
    for (let up = 0; up < 2 && !hasEdge(box) && box.parentElement; up += 1) box = box.parentElement;
    const { bottom, left, width } = box.getBoundingClientRect();
    const x = left + width / 2;
    if (bottom + 5 >= innerHeight || left < 0) return [];
    if (!box.contains(document.elementFromPoint(x, bottom - 3))) return [];
    // Past a focus ring, which would hide what the edge itself does.
    const outside = luminance(x, bottom + 5);
    const best = Math.max(...[0.5, 1, 1.5, 4].map((inset) => contrast(outside, luminance(x, bottom - inset))));
    if (best >= minContrast) return [];
    const name = field.getAttribute("aria-label") ?? field.labels?.[0]?.textContent ??
      document.getElementById(field.getAttribute("aria-labelledby"))?.textContent;
    return [`field-edge: "${name}" is ${best.toFixed(2)}:1 against what is around it. It needs ${minContrast}:1.`];
  });
}

/**
 * Marks what Tab can reach, one of each look, and says how to find it again. Inside an
 * open popup only, because focus outside would close it.
 */
function markFocusable(seen) {
  const popup = [...document.querySelectorAll("[popover]:popover-open, dialog[open], [aria-modal='true']")]
    .filter((element) => element.checkVisibility() && !element.matches("[role=tooltip]"))
    .at(-1);
  const known = new Set(seen);
  const marked = [];
  for (const element of (popup ?? document).querySelectorAll(
    "a[href], button, input, textarea, select, [tabindex='0']",
  )) {
    if (element.tabIndex < 0 || element.matches(":disabled, [role^=menuitem], [role=option]")) continue;
    if (!element.checkVisibility({ visibilityProperty: true }) || element.closest("[inert]")) continue;
    const box = element.getBoundingClientRect();
    if (box.bottom < 0 || box.right < 0 || box.top > innerHeight || box.left > innerWidth) continue;
    const parent = element.closest("[class*='editor-']")?.className ?? "";
    const look = `${element.localName} ${element.type ?? ""} ${element.role ?? ""} ${element.className} in ${parent}`;
    if (known.has(look)) continue;
    known.add(look);
    element.dataset.focusCheck = String(marked.length);
    marked.push({ look, name: element.getAttribute("aria-label") ?? element.textContent.trim().slice(0, 40) });
  }
  return marked;
}

/** What is drawn around the focused element, wide enough for a ring outside of it. */
function areaAround(element) {
  const room = 8;
  const box = element.getBoundingClientRect();
  const x = Math.max(0, box.x - room);
  const y = Math.max(0, box.y - room);
  return {
    x,
    y,
    width: Math.max(1, Math.min(innerWidth, box.right + room) - x),
    height: Math.max(1, Math.min(innerHeight, box.bottom + room) - y),
  };
}

const twoFrames = (page) =>
  page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

/** The control without and with keyboard focus, in the part of the window that `area` picks. */
async function shotsAround(page, control, area) {
  await control.evaluate((element) => {
    document.activeElement?.blur();
    element.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
  await twoFrames(page);
  const clip = area && (await control.evaluate(area));
  const plain = await page.screenshot({ clip, encoding: "base64" });
  await control.evaluate((element) => element.focus({ focusVisible: true, preventScroll: true }));
  await twoFrames(page);
  return [plain, await page.screenshot({ clip, encoding: "base64" })];
}

/** Controls that look the same with and without keyboard focus. */
async function findHiddenFocus(page, seenLooks) {
  const controls = await page.evaluate(markFocusable, [...seenLooks]);
  const problems = [];
  for (const [index, { look, name }] of controls.entries()) {
    seenLooks.add(look);
    const control = await page.$(`[data-focus-check="${index}"]`);
    if (!control) continue;
    const [plain, focused] = await shotsAround(page, control, areaAround);
    if (plain !== focused) continue;
    // Some draw the ring around the card they are in.
    const [plainWindow, focusedWindow] = await shotsAround(page, control);
    if (plainWindow === focusedWindow) {
      problems.push(`focus-visible: "${name}" looks the same with keyboard focus (${look.slice(0, 120)})`);
    }
  }
  await page.evaluate(() => {
    for (const marked of document.querySelectorAll("[data-focus-check]")) delete marked.dataset.focusCheck;
  });
  return problems;
}

/** `seenLooks` carries over from scene to scene, so each kind of control is tried once. */
export async function runVisibleControls(page, seenLooks) {
  const still = await page.addStyleTag({ content: HOLD_STILL });
  const focused = await page.evaluateHandle(() => document.activeElement);
  try {
    const cutOff = await page.evaluate(findCutOffPopups);
    // A focused field shows its ring in place of its normal edge.
    await focused.evaluate((element) => element?.blur?.());
    await twoFrames(page);
    const screenshot = await page.screenshot({ encoding: "base64" });
    const faint = await page.evaluate(findFaintFields, screenshot, MIN_EDGE_CONTRAST);
    return [...cutOff, ...faint, ...(await findHiddenFocus(page, seenLooks))];
  } finally {
    await focused.evaluate((element) => element?.focus?.({ preventScroll: true }));
    await still.evaluate((element) => element.remove());
  }
}
