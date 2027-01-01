/**
 * Contrast of text as it is drawn, for what axe leaves undecided: text over
 * waveforms, colored clips, notes, piano keys, dimmed rows and overlays.
 *
 * Three screenshots per scene. The first hides the letters, leaving what is behind
 * them. The second fills each text box with its text color, so opacity and anything
 * drawn on top count. The third fills it with another color: where it matches the
 * second, something covers the text and it is skipped. A popup over the text lets a
 * trace of the color through at some edges, so nearly the same counts as a match.
 */

import { ACCEPTED_ELEMENTS } from "./accepted.mjs";

/** WCAG AA. */
const MIN_CONTRAST = 4.5;
const MIN_CONTRAST_LARGE = 3;

/** The axe rule this extends, so one accepted entry covers both. */
const RULE = "color-contrast";

/** Marks every visible piece of text and returns where it is. */
function collectTexts(acceptedElements) {
  const OFF = ':disabled, [aria-disabled="true"], [data-disabled]';
  const texts = [];
  const elements = [];
  // A modal dims the window behind it on purpose.
  const modal = document.querySelector(":modal, [aria-modal='true']");
  const walker = document.createTreeWalker(modal ?? document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const element = node.parentElement;
    const text = node.data.trim();
    if (!text || element.closest("script, style, option")) continue;
    if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const box = range.getBoundingClientRect();
    const visible = { left: box.left, top: box.top, right: box.right, bottom: box.bottom };
    for (let parent = element; parent; parent = parent.parentElement) {
      if (getComputedStyle(parent).overflow === "visible") continue;
      const clip = parent.getBoundingClientRect();
      visible.left = Math.max(visible.left, clip.left);
      visible.top = Math.max(visible.top, clip.top);
      visible.right = Math.min(visible.right, clip.right);
      visible.bottom = Math.min(visible.bottom, clip.bottom);
    }
    // A row cut off by a scroll edge says little about its color.
    if (visible.right - visible.left < 3) continue;
    if (visible.bottom - visible.top < box.height / 2) continue;
    const { color, fontSize, fontWeight } = getComputedStyle(element);
    const size = Number.parseFloat(fontSize);
    element.dataset.contrastText = "";
    element.style.setProperty("--contrast-text", color);
    elements.push(element);
    texts.push({
      acceptedIndex: acceptedElements.findIndex(({ within }) => element.matches(within)),
      text: text.slice(0, 40),
      where: element.closest("[class*='editor-']")?.className.split(" ")[0] ?? element.localName,
      isLarge: size >= 24 || (size >= 18.66 && Number(fontWeight) >= 700),
      isOff: element.closest(OFF) !== null,
      visible,
    });
  }
  // Text under a menu's own text cannot be told apart by color, so ask what is on top.
  const hittable = document.head.appendChild(document.createElement("style"));
  hittable.textContent = "* { pointer-events: auto !important; }";
  const readable = texts.filter(({ visible }, index) => {
    const element = elements[index];
    const x = (visible.left + visible.right) / 2;
    const y = (visible.top + visible.bottom) / 2;
    const hit = document.elementFromPoint(x, y);
    // The middle can also be between two lines of a menu, whose boxes still reach into this one.
    const popup = hit?.closest("[popover], [role=dialog], [role=menu], [role=listbox]");
    if (popup && !popup.contains(element)) return false;
    const top = hit?.closest("[data-contrast-text]");
    return !top || top.contains(element) || element.contains(top);
  });
  hittable.remove();
  return readable;
}

function clearMarks() {
  for (const element of document.querySelectorAll("[data-contrast-text]")) {
    delete element.dataset.contrastText;
    element.style.removeProperty("--contrast-text");
  }
}

const HOLD_STILL =
  "*, *::before, *::after { transition: none !important; animation: none !important; }";
const HIDE_LETTERS = `
  * { -webkit-text-fill-color: transparent !important; text-shadow: none !important; caret-color: transparent !important; }
`;
const fillText = (color) =>
  `[data-contrast-text] { background: ${color} !important; background-clip: border-box !important; }`;

async function screenshotWith(page, css) {
  const style = await page.addStyleTag({ content: css });
  const image = await page.screenshot({ encoding: "base64" });
  await style.evaluate((element) => element.remove());
  return image;
}

/** How far a color channel, 0 to 255, may differ where something covers the text. */
const MAX_BLEED = 8;

/** Runs in the page, which can decode the screenshots. */
async function measure(texts, images, maxBleed) {
  const [behind, filled, marked] = await Promise.all(
    images.map(async (base64) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
      context.drawImage(bitmap, 0, 0);
      return context.getImageData(0, 0, bitmap.width, bitmap.height);
    }),
  );
  const scale = behind.width / window.innerWidth;
  const colorAt = ({ data, width }, x, y) => data.subarray((y * width + x) * 4, (y * width + x) * 4 + 3);
  const luminance = (color) => {
    const [r, g, b] = Array.from(color, (channel) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const hex = (color) => `#${Array.from(color, (c) => c.toString(16).padStart(2, "0")).join("")}`;

  return texts.flatMap(({ visible, ...text }) => {
    const samples = [];
    const right = Math.min(visible.right * scale, behind.width) - 1;
    const bottom = Math.min(visible.bottom * scale, behind.height) - 1;
    for (let y = Math.max(0, Math.ceil(visible.top * scale)); y < bottom; y += 1) {
      for (let x = Math.max(0, Math.ceil(visible.left * scale)); x < right; x += 2) {
        const foreground = colorAt(filled, x, y);
        const isCovered = colorAt(marked, x, y).every(
          (channel, i) => Math.abs(channel - foreground[i]) <= maxBleed,
        );
        if (isCovered) continue;
        const background = colorAt(behind, x, y);
        const [dark, light] = [luminance(foreground), luminance(background)].sort((a, b) => a - b);
        samples.push({ ratio: (light + 0.05) / (dark + 0.05), foreground, background });
      }
    }
    if (samples.length === 0) return [];
    // The harder quarter of the text, so a stray line behind one letter does not count.
    samples.sort((a, b) => a.ratio - b.ratio);
    const { ratio, foreground, background } = samples[Math.floor(samples.length / 4)];
    return [{ ...text, ratio, foreground: hex(foreground), background: hex(background) }];
  });
}

/** Every visible text with its contrast, lowest first. */
async function measureTextContrast(page, acceptedElements) {
  const texts = await page.evaluate(collectTexts, acceptedElements);
  const still = await page.addStyleTag({ content: HOLD_STILL });
  const images = [];
  for (const fill of ["", fillText("var(--contrast-text)"), fillText("#f0f")]) {
    images.push(await screenshotWith(page, HIDE_LETTERS + fill));
  }
  const measured = await page.evaluate(measure, texts, images, MAX_BLEED);
  await page.evaluate(clearMarks);
  // Until the real colors are drawn again, or controls fade back to them under axe.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await still.evaluate((element) => element.remove());
  return measured.sort((a, b) => a.ratio - b.ratio);
}

/** WCAG asks nothing of text in a control that is off. */
const isTooFaint = ({ isLarge, isOff, ratio }) =>
  !isOff && ratio < (isLarge ? MIN_CONTRAST_LARGE : MIN_CONTRAST);

/** `accepted` holds the entries of ACCEPTED_ELEMENTS that covered a finding. */
export async function runDrawnContrast(page) {
  const acceptedElements = ACCEPTED_ELEMENTS.filter(({ rule }) => rule === RULE);
  const faint = (await measureTextContrast(page, acceptedElements)).filter(isTooFaint);
  return {
    problems: faint
      .filter(({ acceptedIndex }) => acceptedIndex === -1)
      .map(
        ({ background, foreground, isLarge, ratio, text, where }) =>
          `${RULE}: drawn text "${text}" in ${where} is ${ratio.toFixed(2)}:1, ${foreground} on ${background}. ` +
          `It needs ${isLarge ? MIN_CONTRAST_LARGE : MIN_CONTRAST}:1.`,
      ),
    accepted: new Set(
      faint.filter((t) => t.acceptedIndex !== -1).map((t) => acceptedElements[t.acceptedIndex]),
    ),
  };
}
