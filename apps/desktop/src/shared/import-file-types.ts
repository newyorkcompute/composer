export const MIDI_EXTENSIONS = ["mid", "midi"] as const;
/** Prefer `.musicxml` only — bare `.xml` is too ambiguous for import. */
export const MUSICXML_EXTENSIONS = ["musicxml"] as const;
export const AUDIO_EXTENSIONS = [
  "wav",
  "aif",
  "aiff",
  "mp3",
  "m4a",
  "flac",
  "ogg",
] as const;

export type ImportFileKind = "midi" | "musicxml" | "audio";

const MIDI_EXTENSION_SET = new Set<string>(MIDI_EXTENSIONS);
const MUSICXML_EXTENSION_SET = new Set<string>(MUSICXML_EXTENSIONS);
const AUDIO_EXTENSION_SET = new Set<string>(AUDIO_EXTENSIONS);

export function extensionOf(fileName: string): string {
  const lastDot = fileName.lastIndexOf(".");
  if (lastDot <= 0 || lastDot === fileName.length - 1) return "";
  return fileName.slice(lastDot + 1).toLowerCase();
}

export function classifyImportFileName(fileName: string): ImportFileKind | null {
  const extension = extensionOf(fileName);
  if (MIDI_EXTENSION_SET.has(extension)) return "midi";
  if (MUSICXML_EXTENSION_SET.has(extension)) return "musicxml";
  if (AUDIO_EXTENSION_SET.has(extension)) return "audio";
  return null;
}

export function isMidiFileName(fileName: string): boolean {
  return classifyImportFileName(fileName) === "midi";
}

export function isMusicXmlFileName(fileName: string): boolean {
  return classifyImportFileName(fileName) === "musicxml";
}

export function isAudioFileName(fileName: string): boolean {
  return classifyImportFileName(fileName) === "audio";
}
