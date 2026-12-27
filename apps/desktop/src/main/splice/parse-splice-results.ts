import {
  splicePageSchema,
  spliceSoundRefSchema,
  type SpliceSearchResult,
  type SpliceSound,
} from "../../shared/splice";

const field = (block: string, label: string): string | null =>
  new RegExp(`(?:^|\\| )(?:\\*\\*)?${label}:(?:\\*\\*)? ([^|\\n]+)`, "m")
    .exec(block)?.[1]
    ?.trim() ?? null;

const numberField = (block: string, label: string): number | null => {
  const value = Number.parseFloat(field(block, label) ?? "");
  return Number.isFinite(value) ? value : null;
};

function parseSound(block: string): SpliceSound | null {
  const ref = spliceSoundRefSchema.safeParse({
    id: field(block, "Asset UUID"),
    name: /^\d+\. (.+)$/m.exec(block)?.[1]?.trim(),
  });
  if (!ref.success) return null;
  const key = field(block, "Key");
  return {
    ...ref.data,
    kind: field(block, "Type") === "oneshot" ? "one-shot" : "loop",
    pack: field(block, "Pack"),
    bpm: numberField(block, "BPM"),
    key: key && key[0]!.toUpperCase() + key.slice(1),
    durationSeconds: numberField(block, "Duration"),
    page: splicePageSchema.safeParse(field(block, "Link")).data ?? null,
  };
}

/** Splice answers a search with text for a chat, so the list is read back out of it. */
export function parseSpliceSearch(text: string): SpliceSearchResult {
  const [, ...blocks] = text.split(/^### (?=\d+\. )/m);
  const sounds = blocks.map(parseSound).filter((sound) => sound !== null);
  if (blocks.length > 0 && sounds.length === 0) {
    throw new Error("Composer could not read Splice’s answer.");
  }
  const total = Number(/ of (\d+) total results/.exec(text)?.[1] ?? sounds.length);
  return { sounds, total, hasMore: text.includes("More results are available") };
}

/** The temporary address of a sound's file, or null if Splice did not give one. */
export function parseSpliceDownloadUrl(text: string): string | null {
  const links = text.match(/https:\/\/[^\s<>"'`)\]]+/g) ?? [];
  return links.find((link) => !/^https:\/\/([\w-]+\.)?splice\.com\/(plans|sounds)\b/.test(link)) ?? null;
}
