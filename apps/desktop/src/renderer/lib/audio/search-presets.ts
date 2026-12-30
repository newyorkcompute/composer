/**
 * What the makers of presets put in a name to say what kind of sound it is, such as "PD" in
 * "PD Hold This Note". Each line starts with what people ask for.
 */
const KINDS = [
  ["pad", "pads", "pd", "atmosphere", "atmo", "at", "ambient", "drone"],
  ["bass", "basses", "ba", "bs", "bl", "808", "sub", "reese"],
  ["lead", "leads", "ld"],
  ["pluck", "plucks", "plucked", "pl"],
  ["keys", "key", "ky", "piano", "organ", "bell", "bells", "ep"],
  ["chord", "chords", "ch", "stab", "stabs"],
  ["synth", "synths", "sy", "syn"],
  ["arp", "arps", "sequence", "seq", "sq"],
  ["fx", "sfx", "effect", "effects", "riser", "risers", "impact", "transition", "trans"],
  ["drum", "drums", "dr", "perc", "percussion", "kick", "snare", "hat", "hh"],
  ["vocal", "vocals", "vox", "voice", "voices", "vx", "choir"],
  ["wobble", "wobbles", "wob", "wbl", "growl", "growls"],
  ["brass", "br", "horn", "horns"],
  ["strings", "string", "str"],
] as const;
const KIND_OF = new Map<string, number>(KINDS.flatMap((words, kind) => words.map((word) => [word, kind] as const)));

/** The kind counts most, since a warm bass is no answer to "warm pad", but any pad may be one. */
const POINTS = { kind: 4, name: 2, folder: 1 };

const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\d]+/gu) ?? [];
const kindsOf = (words: readonly string[]) =>
  new Set(words.flatMap((word) => KIND_OF.get(word) ?? []));

function pointsFor(preset: string, wanted: readonly string[]): number {
  const nameAt = preset.lastIndexOf("/") + 1;
  const [folder, name] = [preset.slice(0, nameAt).toLowerCase(), preset.slice(nameAt).toLowerCase()];
  const named = kindsOf(wordsOf(name));
  // A folder such as "Future Bass" also has pads, so it only counts where the name says nothing.
  const kinds = named.size > 0 ? named : kindsOf(wordsOf(folder));
  let points = 0;
  for (const word of wanted) {
    const kind = KIND_OF.get(word);
    if (kind !== undefined && kinds.has(kind)) points += POINTS.kind;
    // react-doctor-disable-next-line react-doctor/js-set-map-lookups -- these are texts, not lists
    if (name.includes(word)) points += POINTS.name;
    // react-doctor-disable-next-line react-doctor/js-set-map-lookups -- these are texts, not lists
    else if (folder.includes(word)) points += POINTS.folder;
  }
  return points;
}

/** As many as there is room for, from all over a list, so that not only its start is ever seen. */
function spread<Item>(items: readonly Item[], room: number): Item[] {
  if (items.length <= room) return [...items];
  return Array.from({ length: room }, (_, index) => items[Math.floor((index * items.length) / room)]!);
}

/** The presets that fit best, best first, and how many fit at all. */
export function searchPresets(
  presets: readonly string[],
  search: string,
  most: number,
): { found: string[]; count: number } {
  const wanted = wordsOf(search);
  const byPoints = new Map<number, string[]>();
  for (const preset of presets) {
    const points = pointsFor(preset, wanted);
    if (points === 0) continue;
    const equals = byPoints.get(points);
    if (equals) equals.push(preset);
    else byPoints.set(points, [preset]);
  }
  const groups = [...byPoints].toSorted(([a], [b]) => b - a).map(([, equals]) => equals);
  const found: string[] = [];
  for (const equals of groups) found.push(...spread(equals, most - found.length));
  return { found, count: groups.flat().length };
}
