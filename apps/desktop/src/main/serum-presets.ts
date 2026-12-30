import { readdir, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { inflate, type ZlibOptions } from "node:zlib";

import type { PluginPreset } from "../shared/native-engine";

const unpack = promisify<Buffer, ZlibOptions, Buffer>(inflate);
const DAMAGED = "The preset’s file is damaged.";
const EXTENSION = /\.fxp$/i;
/** Where Serum keeps its presets, for everyone and for this user. */
const PRESET_FOLDERS = ["/", os.homedir()].map((root) =>
  path.join(root, "Library/Audio/Presets/Xfer Records/Serum Presets/Presets"),
);

/** A header that all VST2 presets have. What follows is what Serum's VST3 takes for its state. */
const HEADER = { bytes: 60, kindAt: 8, kind: "FPCh", pluginAt: 16, plugin: "XfsX", sizeAt: 56 };
/** Of a number. The state is two packed parts, and then how long the first one is. */
const NUMBER_BYTES = 4;
/** Where the first part, once unpacked, has the texts that people wrote. Each ends in a zero. */
const TEXTS = {
  author: [18_848, 18_896],
  description: [18_896, 19_032],
  macros: [[19_040, 19_072], [19_072, 19_104], [19_104, 19_136], [19_136, 19_168]],
} as const;
/** It holds at least that much. */
const LEAST_SETTINGS_BYTES = 19_168;
/** Far more than a preset with its own wavetables unpacks to, so that a bad file can't fill the memory. */
const UNPACKING = { maxOutputLength: 256 * 1024 * 1024 };
/** What a macro is called until its author names it. */
const UNNAMED_MACRO = /^macro \d$/i;

/** One that can't be opened doesn't keep the others from being found. */
async function filesIn(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
  const found = await Promise.all(
    entries.map((entry) => {
      const entryPath = path.join(folder, entry.name);
      // Some folders have the ending too.
      if (entry.isDirectory()) return filesIn(entryPath);
      return entry.isFile() && EXTENSION.test(entry.name) ? [entryPath] : [];
    }),
  );
  return found.flat();
}

/** The files by what the chat calls them: "folder/name". */
async function presetFiles(folders: readonly string[]): Promise<Map<string, string>> {
  const found = await Promise.all(
    folders.map(async (folder) =>
      (await filesIn(folder)).map((file) => [path.relative(folder, file).replace(EXTENSION, ""), file] as const),
    ),
  );
  return new Map(found.flat());
}

export async function listSerumPresets(folders: readonly string[] = PRESET_FOLDERS): Promise<string[]> {
  const files = await presetFiles(folders);
  return [...files.keys()].toSorted((a, b) => a.localeCompare(b));
}

export async function readSerumPreset(
  preset: string,
  folders: readonly string[] = PRESET_FOLDERS,
): Promise<PluginPreset> {
  // Only what is in the list, so that no other file can be read.
  const file = (await presetFiles(folders)).get(preset);
  if (file === undefined) throw new Error("There is no such preset.");
  const bytes = await readFile(file);
  const wordAt = (start: number) => bytes.toString("latin1", start, start + NUMBER_BYTES);
  const isWhole =
    bytes.length > HEADER.bytes + NUMBER_BYTES &&
    wordAt(HEADER.kindAt) === HEADER.kind &&
    wordAt(HEADER.pluginAt) === HEADER.plugin &&
    bytes.readUInt32BE(HEADER.sizeAt) === bytes.length - HEADER.bytes;
  if (!isWhole) throw new Error(DAMAGED);
  return toPreset(bytes.subarray(HEADER.bytes));
}

async function toPreset(sound: Buffer): Promise<PluginPreset> {
  const settingsSize = sound.readUInt32LE(sound.length - NUMBER_BYTES);
  const parts = [sound.subarray(0, settingsSize), sound.subarray(settingsSize, -NUMBER_BYTES)];
  // Serum doesn't say when something is wrong, and would play its own first sound or a garbled one.
  const [settings] = await Promise.all(parts.map((part) => unpack(part, UNPACKING))).catch((cause: unknown) => {
    throw new Error(DAMAGED, { cause });
  });
  const textAt = ([start, end]: readonly [number, number]) => {
    const text = settings!.toString("latin1", start, end).split("\0", 1)[0]!.trim();
    // A few files have other bytes there.
    return /[\p{L}\d]/u.test(text) && !/\p{Cc}/u.test(text) ? text : "";
  };
  if (settings!.length < LEAST_SETTINGS_BYTES) throw new Error(DAMAGED);
  // The engine takes the size of the sound's part first, and Serum has no other part.
  const size = Buffer.alloc(NUMBER_BYTES);
  size.writeUInt32LE(sound.length);
  return {
    state: Buffer.concat([size, sound]).toString("base64"),
    author: textAt(TEXTS.author),
    description: textAt(TEXTS.description),
    macros: TEXTS.macros.map(textAt).filter((name) => name !== "" && !UNNAMED_MACRO.test(name)),
  };
}
