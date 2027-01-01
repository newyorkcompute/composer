/** In ems. A little more than an average letter of Geist SemiBold. */
const LETTER_WIDTH = 0.58;
const LARGEST = 104;
const SMALLEST = 44;

/** How large a title can be when its longest word has to fit on a line of this width. Long titles are smaller. */
export function titleSize(title: string, width: number): number {
  const longestWord = Math.max(...title.split(/\s+/).map((word) => word.length));
  const forLength = title.length <= 18 ? LARGEST : title.length <= 36 ? 84 : title.length <= 64 ? 68 : SMALLEST;
  return Math.round(Math.max(SMALLEST, Math.min(forLength, width / (longestWord * LETTER_WIDTH))));
}
