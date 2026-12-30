/** A kind of sound that people ask for. */
interface Kind {
  /** How makers say only that in a name, often in short, such as "PD" in "PD Hold This Note". */
  marks: string[];
  /** Words that say more than the kind, so a preset with the same word fits better. */
  examples?: string[];
}

const KINDS: Kind[] = [
  { marks: ["pad", "pads", "pd", "at", "atmo", "atmosphere"], examples: ["ambient", "drone"] },
  { marks: ["bass", "basses", "ba", "bs"], examples: ["808", "sub", "reese"] },
  { marks: ["lead", "leads", "ld"] },
  { marks: ["pluck", "plucks", "plucked", "pl", "pk"] },
  { marks: ["keys", "key", "ky"], examples: ["piano", "organ"] },
  { marks: ["bell", "bells", "bl"] },
  { marks: ["chord", "chords", "ch", "chd"], examples: ["stab", "stabs"] },
  { marks: ["seq", "sq", "sequence"], examples: ["arp", "arps"] },
  { marks: ["fx", "sfx", "effect", "effects"], examples: ["riser", "risers", "impact", "transition", "trans"] },
  { marks: ["drum", "drums", "dr", "perc", "percussion", "pr"], examples: ["kick", "snare", "hat"] },
  { marks: ["vocal", "vocals", "vox", "voice", "voices"], examples: ["choir"] },
  { marks: ["wobble", "wobbles", "wbl"], examples: ["growl", "growls"] },
  { marks: ["brass"], examples: ["horn", "horns"] },
  { marks: ["strings", "string", "str"] },
];
/** Said of almost anything, so it only counts where a name has nothing better. */
const SYNTH: Kind = { marks: ["synth", "synths", "sy", "syn"] };

const byWord = (words: (kind: Kind) => string[]) =>
  new Map([...KINDS, SYNTH].flatMap((kind) => words(kind).map((word) => [word, kind] as const)));
const MARKED = byWord(({ marks }) => marks);
const KIND_OF = byWord(({ marks, examples = [] }) => [...marks, ...examples]);

const POINTS = { name: 2, folder: 1 };
/** Shorter words are parts of too many others, as "sub" is of "subtle". */
const LEAST_PART = 4;

const wordsOf = (text: string) => text.toLowerCase().match(/\p{L}+|\d+/gu) ?? [];

/** Most names start with it. "BA Bass Pad" is a bass. */
function kindOf(words: readonly string[]): Kind | undefined {
  const kinds = words.flatMap((word) => KIND_OF.get(word) ?? []);
  return kinds.find((kind) => kind !== SYNTH) ?? kinds[0];
}

const hasWord = (words: readonly string[], wanted: string) =>
  words.some((word) => word === wanted || (wanted.length >= LEAST_PART && word.includes(wanted)));

interface Match {
  preset: string;
  points: number;
}

/** The best ones there is room for. Of equals, some from all over, so that not only the first are ever seen. */
function takeBest(matches: readonly Match[], room: number): string[] {
  const taken: string[] = [];
  const equals = Map.groupBy(matches, ({ points }) => points);
  for (const [, group] of [...equals].toSorted(([a], [b]) => b - a)) {
    const count = Math.min(group.length, room - taken.length);
    for (let index = 0; index < count; index += 1) {
      taken.push(group[Math.floor((index * group.length) / count)]!.preset);
    }
  }
  return taken;
}

/**
 * The presets that fit a search, best first, and how many fit at all. First come those of the right
 * kind with other words of the search. The rest of the room is shared by those that only have one
 * of the two: any pad may be warm, and a "SY Supersaw" can be a lead.
 */
export function searchPresets(
  presets: readonly string[],
  search: string,
  most: number,
): { found: string[]; count: number } {
  const searched = wordsOf(search);
  // "Future bass chords" are chords.
  const kind = KIND_OF.get(searched.findLast((word) => KIND_OF.has(word)) ?? "");
  const wanted = searched.filter((word) => !kind || MARKED.get(word) !== kind);
  const spelledOut = kind?.marks.filter((mark) => mark.length >= LEAST_PART) ?? [];
  const both: Match[] = [];
  const onlyKind: Match[] = [];
  const onlyWords: Match[] = [];
  for (const preset of presets) {
    const nameAt = preset.lastIndexOf("/") + 1;
    const folder = wordsOf(preset.slice(0, nameAt));
    const name = wordsOf(preset.slice(nameAt));
    const pointsOf = (word: string) =>
      hasWord(name, word) ? POINTS.name : hasWord(folder, word) ? POINTS.folder : 0;
    const points = wanted.reduce((sum, word) => sum + pointsOf(word), 0);
    // A folder such as "Future Bass" also has pads, so it only counts where the name says nothing.
    const isKind = kind !== undefined && (kindOf(name) ?? kindOf(folder)) === kind;
    if (isKind) (points > 0 ? both : onlyKind).push({ preset, points });
    else if (kind) {
      // Its folder says too little about a sound of another kind, but "PL Big Bells" may do for a bell.
      const isSpelledOut = spelledOut.some((mark) => hasWord(name, mark));
      const inName = wanted.filter((word) => hasWord(name, word)).length + Number(isSpelledOut);
      if (inName > 0) onlyWords.push({ preset, points: inName });
    } else if (points > 0) onlyWords.push({ preset, points });
  }
  const found = takeBest(both, most);
  const room = most - found.length;
  const forWords = Math.max(Math.floor(room / 2), room - onlyKind.length);
  const words = takeBest(onlyWords, forWords);
  found.push(...takeBest(onlyKind, room - words.length), ...words);
  return { found, count: both.length + onlyKind.length + onlyWords.length };
}
