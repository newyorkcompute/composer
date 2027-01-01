import { MUSIC_PROVIDER_NAMES, type MusicProviderId } from "@composer/ai-music/music-provider";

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

export type SampleLibraryKind = "loop" | "one-shot";

const LOOP_KEYWORDS = ["loop", "loops", "groove", "beat"] as const;
const ONE_SHOT_KEYWORDS = [
  "one shot",
  "oneshot",
  "hit",
  "hits",
  "shot",
  "stab",
  "impact",
] as const;

export interface SampleLibraryRoot {
  path: string;
  name: string;
  addedAt: string;
}

/** How a sample in the generated folder was made. */
export interface GeneratedSampleDetails {
  prompt: string;
  /** Null when Composer's record of the file is gone. */
  providerId: MusicProviderId | null;
  durationMs: number | null;
  createdAt: string;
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
  /** Only on audio that Composer generated. */
  generated?: GeneratedSampleDetails;
}

export interface SampleLibraryScanResult {
  entries: SampleLibraryEntry[];
  truncated: boolean;
  rootCount: number;
}

/**
 * Live indexing update.
 * `found` climbs while folders are listed. `total` stays null until every
 * folder has been listed, then `indexed` climbs to `total`.
 */
export interface SampleLibraryScanProgress {
  indexed: number;
  found: number;
  total: number | null;
}

function isWholeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

export function parseSampleLibraryScanProgress(
  value: unknown,
): SampleLibraryScanProgress | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as { indexed?: unknown; found?: unknown; total?: unknown };
  if (!isWholeNumber(record.indexed) || !isWholeNumber(record.found)) return null;
  if (record.total !== null && !isWholeNumber(record.total)) return null;
  return {
    indexed: record.indexed,
    found: record.found,
    total: record.total,
  };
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
    "perc",
    "percussion",
    "break",
    "breakbeat",
    "clap",
    "tom",
    "cymbal",
    "rim",
  ],
  Bass: ["bass", "subbass", "808"],
  Keys: [
    "piano",
    "keys",
    "key",
    "epiano",
    "rhodes",
    "organ",
    "clav",
    "synth",
    "pad",
    "lead",
  ],
  Guitar: ["guitar", "gtr", "strum", "riff", "acoustic"],
  Vocals: ["vocal", "vocals", "vox", "voice", "choir", "rap"],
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

/** The haystack holds only words and single spaces. */
function matchesSampleKeyword(haystack: string, keywords: readonly string[]): boolean {
  return keywords.some((keyword) => ` ${haystack} `.includes(` ${keyword} `));
}

/**
 * Infer instrument tags from a sample's relative path + filename.
 * Returns at least `Other` when nothing matches.
 */
export function inferSampleTags(
  relativePath: string,
): SampleLibraryInstrumentTag[] {
  const haystack = haystackFromRelativePath(relativePath);
  const matched = SAMPLE_LIBRARY_INSTRUMENT_TAGS.filter(
    (tag) => tag !== "Other" && matchesSampleKeyword(haystack, TAG_KEYWORDS[tag]),
  );
  return matched.length > 0 ? matched : ["Other"];
}

function looksLikeLoop(haystack: string): boolean {
  return matchesSampleKeyword(haystack, LOOP_KEYWORDS) || haystack.includes("bpm");
}

function looksLikeOneShot(haystack: string): boolean {
  return matchesSampleKeyword(haystack, ONE_SHOT_KEYWORDS);
}

const SAMPLE_KEY_PATTERN =
  /(?:^|[_\-\s./])([A-G](?:#|b)?)(m|min|minor)?(?=[_\-\s./]|$)/i;

/** BPM written into a sample name, such as `Beat_128bpm` or `100.98bpm`. */
export function inferSampleBpm(relativePath: string): number | null {
  const match = relativePath.match(/(?<![\d.])(\d{2,3}(?:\.\d+)?)\s*bpm/i);
  if (!match?.[1]) return null;
  const bpm = Number(match[1]);
  if (bpm < 40 || bpm > 300) return null;
  return bpm;
}

/** Musical key when the filename has one as its own token, such as `F#` or `Am`. */
export function inferSampleKey(relativePath: string): string | null {
  const fileName = relativePath.split(/[\\/]/).pop() ?? relativePath;
  const match = fileName.match(SAMPLE_KEY_PATTERN);
  const raw = match?.[1];
  if (!raw) return null;
  const letter = raw[0]?.toUpperCase() ?? "";
  const accidental = raw[1]?.toLowerCase() === "b" ? "b" : raw[1] === "#" ? "#" : "";
  const minor = Boolean(match?.[2]);
  return `${letter}${accidental}${minor ? "m" : ""}`;
}

/** The name of the folder that a sample is directly in. */
export function sampleFolderName({ absolutePath }: Pick<SampleLibraryEntry, "absolutePath">): string {
  return absolutePath.split(/[\\/]/).at(-2) ?? "";
}

export function formatPreviewClock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(total / 60);
  const remain = total % 60;
  return `${minutes}:${remain.toString().padStart(2, "0")}`;
}

/** Such as `Google Lyria · Dec 25`. */
export function describeGeneratedSample({
  providerId,
  createdAt,
}: Pick<GeneratedSampleDetails, "providerId" | "createdAt">): string {
  return [
    providerId && MUSIC_PROVIDER_NAMES[providerId],
    new Date(createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
  ]
    .filter(Boolean)
    .join(" · ");
}

const MAX_LABEL_WORDS = 4;

/**
 * A prompt's own label, such as `Synth Arp` in `Synth Arp: a shimmering arpeggio`. Without one,
 * its first few words: `Psychedelic surf-rock` in `Psychedelic surf-rock with spring reverb`.
 */
export function shortPromptName(prompt: string): string {
  const [label = "", ...described] = prompt.split(":");
  const isLabeled = described.length > 0 && label.trim().split(/\s+/).length <= MAX_LABEL_WORDS;
  const name = isLabeled
    ? label.trim()
    : (prompt
        .trim()
        .replace(/^(?:an?|the)\s+/i, "")
        .split(/[,;:]|[.!?](?:\s|$)|\s(?:with|that)\s/i)[0] ?? "")
        .trim();
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : prompt;
}

/** Gives each a short name. Of those that share one, the oldest has no number. `entries` are newest first. */
export function nameGeneratedSamples(entries: readonly SampleLibraryEntry[]): SampleLibraryEntry[] {
  const oldestFirst = entries
    .toReversed()
    .map((entry) => ({ ...entry, name: shortPromptName(entry.generated?.prompt ?? entry.name) }));
  // A prompt's own label can look numbered too, such as `Bells 2: bright`.
  const taken = new Set(oldestFirst.map(({ name }) => name));
  const counts = new Map<string, number>();
  return oldestFirst
    .map((entry) => {
      let count = (counts.get(entry.name) ?? 0) + 1;
      while (count > 1 && taken.has(`${entry.name} ${count}`)) count += 1;
      counts.set(entry.name, count);
      if (count === 1) return entry;
      const name = `${entry.name} ${count}`;
      taken.add(name);
      return { ...entry, name };
    })
    .reverse();
}

/** What a row has room for beside the name: a length, or the tempo or key that a file's name gives. */
export function describeSampleBriefly({
  generated,
  relativePath,
}: Pick<SampleLibraryEntry, "generated" | "relativePath">): string | null {
  if (generated) {
    return generated.durationMs === null ? null : formatPreviewClock(generated.durationMs / 1000);
  }
  const bpm = inferSampleBpm(relativePath);
  return bpm === null ? inferSampleKey(relativePath) : `${Math.round(bpm)} bpm`;
}

/**
 * Preview caption in Logic's order: tempo, bar length, key.
 * Bar length assumes 4/4 and only appears for loops whose name includes a BPM.
 */
export function describeSamplePreview(
  relativePath: string,
  durationSeconds: number | null,
): string {
  const bpm = inferSampleBpm(relativePath);
  const key = inferSampleKey(relativePath);
  const duration =
    durationSeconds !== null && durationSeconds > 0 ? durationSeconds : null;
  const parts: string[] = [];
  if (bpm) parts.push(`${bpm} bpm`);
  if (bpm && duration && inferSampleKind(relativePath) === "loop") {
    const bars = Math.max(1, Math.round(duration / ((60 / bpm) * 4)));
    parts.push(`${bars} ${bars === 1 ? "Bar" : "Bars"}`);
  } else if (duration && !bpm) {
    parts.push(formatPreviewClock(duration));
  }
  if (key) parts.push(key);
  return parts.join(" · ");
}

/**
 * Loops are named like loops (or carry a BPM). Everything else is a one-shot,
 * including unlabeled hits.
 */
export function inferSampleKind(relativePath: string): SampleLibraryKind {
  const fileName = relativePath.split(/[\\/]/).pop() ?? relativePath;
  const fileHaystack = haystackFromRelativePath(fileName);
  const pathHaystack = haystackFromRelativePath(relativePath);

  if (looksLikeLoop(fileHaystack)) return "loop";
  if (looksLikeOneShot(fileHaystack)) return "one-shot";
  if (looksLikeLoop(pathHaystack)) return "loop";
  if (looksLikeOneShot(pathHaystack)) return "one-shot";
  return "one-shot";
}

export function entryMatchesInstrumentFilter(
  entry: Pick<SampleLibraryEntry, "tags">,
  filter: SampleLibraryInstrumentTag | "All",
): boolean {
  if (filter === "All") return true;
  return entry.tags.includes(filter);
}

export function entryMatchesSearch(
  entry: Pick<SampleLibraryEntry, "name" | "relativePath" | "generated">,
  query: string,
): boolean {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return true;
  return [entry.name, entry.relativePath, entry.generated?.prompt].some((text) =>
    text?.toLowerCase().includes(trimmed),
  );
}

/** What is directly inside a folder of samples. */
export interface SampleFolderContents {
  folders: SampleFolder[];
  files: SampleLibraryEntry[];
}

export interface SampleFolder extends SampleFolderContents {
  name: string;
}

const NAME_ORDER = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Sorts the samples of one library root into their folders, each in name order. */
export function buildSampleTree(entries: readonly SampleLibraryEntry[]): SampleFolderContents {
  const root: SampleFolderContents = { folders: [], files: [] };
  const byPath = new Map<string, SampleFolderContents>([["", root]]);

  const folderAt = (path: string): SampleFolderContents => {
    const known = byPath.get(path);
    if (known) return known;
    const slash = path.lastIndexOf("/");
    const folder: SampleFolder = { name: path.slice(slash + 1), folders: [], files: [] };
    byPath.set(path, folder);
    folderAt(slash === -1 ? "" : path.slice(0, slash)).folders.push(folder);
    return folder;
  };

  for (const entry of entries) {
    const relative = entry.relativePath.replace(/\\/g, "/");
    const slash = relative.lastIndexOf("/");
    folderAt(slash === -1 ? "" : relative.slice(0, slash)).files.push(entry);
  }
  for (const { folders, files } of byPath.values()) {
    folders.sort((a, b) => NAME_ORDER.compare(a.name, b.name));
    files.sort((a, b) => NAME_ORDER.compare(a.name, b.name));
  }
  return root;
}

export function filterSampleLibraryEntries<T extends SampleLibraryEntry>(
  entries: T[],
  options: {
    instrument: SampleLibraryInstrumentTag | "All";
    search: string;
    kind?: SampleLibraryKind;
  },
): T[] {
  return entries.filter((entry) => {
    if (!entryMatchesInstrumentFilter(entry, options.instrument)) return false;
    if (!entryMatchesSearch(entry, options.search)) return false;
    if (options.kind && inferSampleKind(entry.relativePath) !== options.kind) {
      return false;
    }
    return true;
  });
}
