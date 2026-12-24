import { MAX_LYRICS_LENGTH } from "@composer/desktop/shared/music-generation-provenance";

/**
 * The words from the text Lyria returns with its audio, each section under its
 * name: `[Verse]`. The text also holds a `# Title`, notes on lines starting
 * with `>`, and `## Verse` headings. Text without a section that has words is
 * something else, such as a question about the request.
 */
export function parseLyriaLyrics(text: string): string | undefined {
  const sections = text
    .split(/^##[ \t]+/m)
    .slice(1)
    .flatMap((section) => {
      const [name = "", ...lines] = section.split(/\r?\n/);
      const words = lines
        .filter((line) => !/^\s*[>#]/.test(line))
        .join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
      return words ? [`[${name.trim()}]\n${words}`] : [];
    });
  return sections.join("\n\n").slice(0, MAX_LYRICS_LENGTH).trim() || undefined;
}
