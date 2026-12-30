import { MAX_LYRICS_LENGTH } from "@composer/song/music-generation-provenance";

import { MAX_TIMED_SECTIONS, type TimedSection } from "./result";

/** What Lyria writes for a section whose words an edit left alone. */
const UNCHANGED = "<unchanged_lyrics>";
/** Some replies time sections and lines: `[0:09.8]`, or `[0:09.8-0:40.9]`. */
const TIMES = /[ \t]*\[\d+:\d+(?:\.\d+)?(?:-\d+:\d+(?:\.\d+)?)?\][ \t]*/g;

/**
 * The words from the text Lyria returns with its audio, each section under its
 * name: `[Verse]`. The text also holds a `# Title`, notes on lines starting
 * with `>`, and `## Verse` headings. Text without a section that has words is
 * something else, such as a question about the request. Sections that an edit
 * left alone take their words from `sourceLyrics`, the words before the edit.
 */
export function parseLyriaLyrics(
  text: string,
  sourceLyrics = "",
): string | undefined {
  const takeSourceWords = sourceWordsByName(sourceLyrics);
  const sections = text
    .split(/^##[ \t]+/m)
    .slice(1)
    .flatMap((section) => {
      const [heading = "", ...lines] = section.split(/\r?\n/);
      const name = heading.replace(TIMES, "").trim();
      const written = lines
        .filter((line) => !/^\s*[>#]/.test(line))
        .join("\n")
        .replace(TIMES, "")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
      const sourceWords = written && takeSourceWords(name);
      const words = written.replace(UNCHANGED, () => sourceWords).trim();
      return words ? [`[${name}]\n${words}`] : [];
    });
  return sections.join("\n\n").slice(0, MAX_LYRICS_LENGTH).trim() || undefined;
}

/** Hands out the words of each section in order, since a song can have two verses. */
function sourceWordsByName(lyrics: string): (name: string) => string {
  const sections = [
    ...lyrics.replace(TIMES, "").replaceAll(UNCHANGED, "").matchAll(/^\[(.+)\]\n([^[]*)/gm),
  ].map(([, name, words]) => ({ name, words: words!.trim() }));
  return (name) => {
    const index = sections.findIndex((section) => section.name === name);
    return index < 0 ? "" : sections.splice(index, 1)[0]!.words;
  };
}

const SECTION_TIMES = /\[(\d+):(\d+(?:\.\d+)?)(?:-(\d+):(\d+(?:\.\d+)?))?\]/;

const toMs = (minutes: string, seconds: string) =>
  Math.round((Number(minutes) * 60 + Number(seconds)) * 1000);

/**
 * When the verse, chorus and other sections of a song play, from the headings in the
 * text Lyria returns, such as `## Verse [0:09.8-0:40.9]`. Many replies leave the
 * times out. If even one section has none, the others can't be trusted to be next to
 * each other, so there are no sections.
 */
export function parseLyriaSections(text: string): TimedSection[] | undefined {
  const sections: TimedSection[] = [];
  for (const [, heading = ""] of text.matchAll(/^##[ \t]+(.+)$/gm)) {
    const name = heading.replace(TIMES, " ").trim();
    const times = SECTION_TIMES.exec(heading);
    if (!name || !times) return undefined;
    const [, startMinutes, startSeconds, endMinutes, endSeconds] = times;
    const startMs = toMs(startMinutes!, startSeconds!);
    const endMs = endMinutes && endSeconds ? toMs(endMinutes, endSeconds) : undefined;
    if (startMs < (sections.at(-1)?.startMs ?? 0)) return undefined;
    if (endMs !== undefined && endMs <= startMs) return undefined;
    sections.push({ name, startMs, ...(endMs !== undefined && { endMs }) });
  }
  return sections.length > 0 && sections.length <= MAX_TIMED_SECTIONS ? sections : undefined;
}
