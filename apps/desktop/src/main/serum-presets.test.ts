import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { afterEach, beforeEach, expect, it } from "vitest";

import { listSerumPresets, readSerumPreset } from "./serum-presets";

/** A made-up preset, laid out the way that Serum saves them. */
function presetFile(texts: Record<number, string>, settingsSize = 20_704): Buffer {
  const settings = Buffer.alloc(settingsSize);
  for (const [at, text] of Object.entries(texts)) settings.write(`${text}\0`, Number(at), "latin1");
  const packed = deflateSync(settings);
  const packedSize = Buffer.alloc(4);
  packedSize.writeUInt32LE(packed.length);
  const sound = Buffer.concat([packed, deflateSync(Buffer.alloc(0)), packedSize]);
  const header = Buffer.alloc(60);
  header.write("CcnK", 0);
  header.writeUInt32BE(header.length + sound.length, 4);
  header.write("FPCh", 8);
  header.write("XfsX", 16);
  header.writeUInt32BE(sound.length, 56);
  return Buffer.concat([header, sound]);
}

let folder: string;
let folders: string[];
beforeEach(async () => {
  folder = await mkdtemp(path.join(os.tmpdir(), "composer-presets-"));
  folders = [path.join(folder, "missing"), path.join(folder, "Presets")];
  await mkdir(path.join(folder, "Presets/Pads/Soft"), { recursive: true });
});
afterEach(() => rm(folder, { recursive: true, force: true }));
const write = (name: string, bytes: Buffer) => writeFile(path.join(folder, "Presets", name), bytes);

it("lists the presets in all folders by name, without other files", async () => {
  await mkdir(path.join(folder, "Presets/Pack.FXP"));
  for (const name of ["Pack.FXP/LD One.fxp", "Top.fxp", "Pads/PD Cloud v1.5.FXP", "Pads/Soft/PD Air.fxp", "Pads/Info.txt"]) {
    await write(name, Buffer.alloc(0));
  }
  expect(await listSerumPresets(folders)).toEqual(["Pack.FXP/LD One", "Pads/PD Cloud v1.5", "Pads/Soft/PD Air", "Top"]);
});

it("reads a preset as the engine takes it, with what its author wrote", async () => {
  const file = presetFile({
    18_848: "Ann Example", 18_896: "MW -> cutoff", 19_040: "Cutoff", 19_072: "MACRO 2", 19_104: "\u00a9\u0001", 19_136: "Size",
  });
  await write("Pads/PD Cloud.fxp", file);
  const { state, ...texts } = await readSerumPreset("Pads/PD Cloud", folders);
  expect(texts).toEqual({ author: "Ann Example", description: "MW -> cutoff", macros: ["Cutoff", "Size"] });
  const bytes = Buffer.from(state, "base64");
  expect(bytes.readUInt32LE(0)).toBe(bytes.length - 4);
  expect(bytes.subarray(4).equals(file.subarray(60))).toBe(true);
});

it("refuses files that are damaged, missing or not presets of Serum", async () => {
  const file = presetFile({});
  const otherPlugin = Buffer.from(file);
  otherPlugin.write("Othr", 16);
  const garbled = Buffer.from(file).fill(7, 60, 80);
  const garbledEnd = Buffer.from(file).fill(7, file.length - 8, file.length - 4);
  await write("Cut.fxp", file.subarray(0, -10));
  await write("Empty.fxp", Buffer.alloc(0));
  await write("Other.fxp", otherPlugin);
  await write("Garbled.fxp", garbled);
  await write("Short.fxp", presetFile({}, 100));
  await write("Garbled end.fxp", garbledEnd);
  await writeFile(path.join(folder, "Secret.fxp"), file);
  for (const name of ["Cut", "Empty", "Other", "Garbled", "Garbled end", "Short"]) {
    await expect(readSerumPreset(name, folders)).rejects.toThrow(/damaged/);
  }
  for (const name of ["Gone", "../Secret"]) await expect(readSerumPreset(name, folders)).rejects.toThrow(/no such/);
});
