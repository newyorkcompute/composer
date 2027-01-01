import { isAudioFileName } from "../../../shared/import-file-types";

/** Files from outside that can go with a message: any number of pictures, or one audio file. */
export type ChatFiles = { kind: "pictures"; files: File[] } | { kind: "audio"; file: File };
export type ChatFilesKind = ChatFiles["kind"];

const isPicture = ({ type }: { type: string }) => type.startsWith("image/");
const isAudio = ({ type }: { type: string }) =>
  type.startsWith("audio/") && !/midi?$/.test(type);

/** What is dragged, if the chat takes it. Until the drop, a browser tells only the types. */
export function draggedChatFiles({ items }: DataTransfer): ChatFilesKind | null {
  const dragged = [...items];
  if (dragged.length === 0 || dragged.some(({ kind }) => kind !== "file")) return null;
  if (dragged.every(isPicture)) return "pictures";
  return dragged.length === 1 && dragged.every(isAudio) ? "audio" : null;
}

/** The files that the chat takes. Null for others, such as MIDI or several audio files. */
export function readChatFiles({ files }: Pick<DataTransfer, "files">): ChatFiles | null {
  const all = [...files];
  const [file] = all;
  if (!file) return null;
  if (all.every(isPicture)) return { kind: "pictures", files: all };
  const isOneAudioFile = all.length === 1 && (isAudio(file) || isAudioFileName(file.name));
  return isOneAudioFile ? { kind: "audio", file } : null;
}

/** The files in a paste. None if it has text of its own, as a copied table does. */
export function pastedChatFiles(data: DataTransfer): ChatFiles | null {
  // Finder adds the names of the files that were copied.
  const names = new Set([...data.files].map(({ name }) => name));
  const lines = data.getData("text/plain").split(/[\r\n]+/);
  return lines.every((line) => line === "" || names.has(line)) ? readChatFiles(data) : null;
}
