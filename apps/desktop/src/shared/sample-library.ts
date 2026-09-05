/** Custom MIME for dragging a library sample onto the arrangement. */
export const LIBRARY_SAMPLE_MIME = "application/x-composer-library-sample";

export const SAMPLE_LIBRARY_INSTRUMENT_TAGS = [
  "Drums",
  "Bass",
  "Keys",
  "Guitar",
  "Vocals",
  "FX",
  "Other",
] as const;

export type SampleLibraryInstrumentTag =
  (typeof SAMPLE_LIBRARY_INSTRUMENT_TAGS)[number];

export interface SampleLibraryRoot {
  path: string;
  name: string;
  addedAt: string;
}

export interface SampleLibraryEntry {
  /** Stable id derived from absolute path. */
  id: string;
  name: string;
  absolutePath: string;
  relativePath: string;
  rootPath: string;
  tags: SampleLibraryInstrumentTag[];
  extension: string;
}

export interface SampleLibraryScanResult {
  entries: SampleLibraryEntry[];
  truncated: boolean;
  rootCount: number;
}

export const SAMPLE_LIBRARY_MAX_DEPTH = 6;
export const SAMPLE_LIBRARY_MAX_ENTRIES = 5_000;

const TAG_KEYWORDS: Record<
  Exclude<SampleLibraryInstrumentTag, "Other">,
  readonly string[]
> = {
  Drums: [
    "drum",
    "drums",
    "kick",
    "snare",
    "hat",
    "hihat",
    "hi-hat",
    "perc",
    "percussion",
    "break",
    "breakbeat",
    "clap",
    "tom",
    "cymbal",
    "rim",
  ],
  Bass: ["bass", "subbass", "808", "sub-bass"],
  Keys: [
    "piano",
    "keys",
    "key",
    "epiano",
    "e-piano",
    "rhodes",
    "organ",
    "clav",
    "synth",
    "pad",
    "lead",
  ],
  Guitar: ["guitar", "gtr", "strum", "riff", "acoustic"],
  Vocals: ["vocal", "vox", "voice", "choir", "rap"],
  FX: [
    "fx",
    "sfx",
    "effect",
    "impact",
    "riser",
    "sweep",
    "noise",
    "whoosh",
    "transition",
  ],
};

/** Normalize a path segment or filename stem for keyword matching. */
export function normalizeSampleToken(value: string): string {
  return value
    .toLowerCase()
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function haystackFromRelativePath(relativePath: string): string {
  return normalizeSampleToken(relativePath.replace(/[\\/]+/g, " "));
}

function keywordMatchesHaystack(haystack: string, keyword: string): boolean {
  const needle = keyword.toLowerCase();
  const padded = ` ${haystack} `;
  return (
    padded.includes(` ${needle} `) ||
    padded.includes(` ${needle}-`) ||
    padded.includes(`-${needle} `)
  );
}

/**
 * Infer instrument tags from a sample's relative path + filename.
 * Returns at least `Other` when nothing matches.
 */
export function inferSampleTags(
  relativePath: string,
): SampleLibraryInstrumentTag[] {
  const haystack = haystackFromRelativePath(relativePath);
  const matched: SampleLibraryInstrumentTag[] = [];

  for (const tag of SAMPLE_LIBRARY_INSTRUMENT_TAGS) {
    if (tag === "Other") continue;
    const keywords = TAG_KEYWORDS[tag];
    if (keywords.some((keyword) => keywordMatchesHaystack(haystack, keyword))) {
      matched.push(tag);
    }
  }

  // Also match exact folder/file tokens against allowlisted tag names.
  const tokens = new Set(haystack.split(/\s+/).filter(Boolean));
  for (const tag of SAMPLE_LIBRARY_INSTRUMENT_TAGS) {
    if (tag === "Other") continue;
    if (tokens.has(tag.toLowerCase()) && !matched.includes(tag)) {
      matched.push(tag);
    }
  }

  return matched.length > 0 ? matched : ["Other"];
}

export function entryMatchesInstrumentFilter(
  entry: Pick<SampleLibraryEntry, "tags">,
  filter: SampleLibraryInstrumentTag | "All",
): boolean {
  if (filter === "All") return true;
  return entry.tags.includes(filter);
}

export function entryMatchesSearch(
  entry: Pick<SampleLibraryEntry, "name" | "relativePath">,
  query: string,
): boolean {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return true;
  return (
    entry.name.toLowerCase().includes(trimmed) ||
    entry.relativePath.toLowerCase().includes(trimmed)
  );
}

export function filterSampleLibraryEntries<T extends SampleLibraryEntry>(
  entries: T[],
  options: {
    instrument: SampleLibraryInstrumentTag | "All";
    search: string;
  },
): T[] {
  return entries.filter(
    (entry) =>
      entryMatchesInstrumentFilter(entry, options.instrument) &&
      entryMatchesSearch(entry, options.search),
  );
}
