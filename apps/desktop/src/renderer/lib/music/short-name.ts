/** A little more than the assistant is asked to keep to, and than fits beside a track's buttons. */
export const MAX_SHORT_NAME_LENGTH = 24;

const LEADING_ARTICLE = /^(?:an?|the)\s+/i;
const FIRST_SENTENCE_END = /[;:.!?](?=\s|$)|[\r\n]/;
const DANGLING_WORDS = /(?:\s+(?:an?|the|and|or|with|for|in|of|on|to|at|by|from|[&+·–—-]))+$/i;

/** A track or clip name made from what the assistant called a part or, failing that, asked for. */
export function shortName(text: string): string {
  const sentence = text.trim().split(FIRST_SENTENCE_END, 1)[0]!;
  const words = sentence.replace(/\s+/g, " ").replace(LEADING_ARTICLE, "").trim();
  const name = cutAtWord(words);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function cutAtWord(words: string): string {
  const characters = [...words];
  if (characters.length <= MAX_SHORT_NAME_LENGTH) return words;
  const start = characters.slice(0, MAX_SHORT_NAME_LENGTH + 1).join("");
  const lastSpace = start.lastIndexOf(" ");
  if (lastSpace <= 0) return characters.slice(0, MAX_SHORT_NAME_LENGTH).join("");
  return start.slice(0, lastSpace).replace(DANGLING_WORDS, "").replace(/,$/, "");
}
