export const MIDI_EXTENSIONS = ["mid", "midi"] as const;
export const AUDIO_EXTENSIONS = [
  "wav",
  "aif",
  "aiff",
  "mp3",
  "m4a",
  "flac",
  "ogg",
] as const;

export type ImportFileKind = "midi" | "audio";

const MIDI_EXTENSION_SET = new Set<string>(MIDI_EXTENSIONS);
const AUDIO_EXTENSION_SET = new Set<string>(AUDIO_EXTENSIONS);

export function extensionOf(fileName: string): string {
  const lastDot = fileName.lastIndexOf(".");
  if (lastDot <= 0 || lastDot === fileName.length - 1) return "";
  return fileName.slice(lastDot + 1).toLowerCase();
}

export function classifyImportFileName(fileName: string): ImportFileKind | null {
  const extension = extensionOf(fileName);
  if (MIDI_EXTENSION_SET.has(extension)) return "midi";
  if (AUDIO_EXTENSION_SET.has(extension)) return "audio";
  return null;
}

export function isMidiFileName(fileName: string): boolean {
  return classifyImportFileName(fileName) === "midi";
}

export function isAudioFileName(fileName: string): boolean {
  return classifyImportFileName(fileName) === "audio";
}
