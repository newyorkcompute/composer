import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { tempDirMaker } from "../test/temp-dirs";
import { GeneratedLibrary } from "./generated-library";

vi.mock("electron", () => ({ dialog: {} }));

const makeTempDir = tempDirMaker();

/** 128 kbit/s, 44.1 kHz. A hundred of these last 2.6 seconds. */
const mp3Frame = Buffer.alloc(417);
mp3Frame.set([0xff, 0xfb, 0x90, 0x44]);
const MP3 = new Uint8Array(Buffer.concat(Array.from({ length: 100 }, () => mp3Frame)));

async function makeLibrary() {
  const folder = await makeTempDir();
  const onChange = vi.fn();
  const library = new GeneratedLibrary(
    { prepare: async () => folder, locations: async () => [folder] },
    onChange,
  );
  return { folder, library, onChange };
}

const bass = { audio: MP3, prompt: "Deep house bass, 122 BPM", providerId: "lyria" } as const;

describe("GeneratedLibrary", () => {
  it("lists nothing before the first generation", async () => {
    const { library } = await makeLibrary();
    await expect(library.list()).resolves.toEqual([]);
  });

  it("keeps audio under its prompt, with how it was made", async () => {
    const { folder, library, onChange } = await makeLibrary();
    await library.keep(bass);

    const [entry] = await library.list();
    expect(entry).toMatchObject({
      name: "Deep house bass",
      relativePath: "Deep house bass, 122 BPM.mp3",
      tags: ["Bass"],
      generated: { prompt: bass.prompt, providerId: "lyria", durationMs: 2612 },
    });
    await expect(library.readFile(entry!.id)).resolves.toEqual({
      name: "Deep house bass, 122 BPM.mp3",
      data: MP3,
    });
    expect((await readdir(path.join(folder, "Generated"))).sort()).toEqual([
      ".Deep house bass, 122 BPM.mp3.json",
      "Deep house bass, 122 BPM.mp3",
    ]);
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("keeps every one of several made at once from the same prompt, newest first", async () => {
    const { library } = await makeLibrary();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime("2026-12-24T10:00:00Z");
      await library.keep({ ...bass, prompt: "Older" });
      vi.setSystemTime("2026-12-25T10:00:00Z");
      await Promise.all([library.keep(bass), library.keep(bass)]);
    } finally {
      vi.useRealTimers();
    }

    const entries = await library.list();
    expect(entries.map(({ name }) => name)).toEqual(["Deep house bass 2", "Deep house bass", "Older"]);
    expect(entries.map(({ relativePath }) => relativePath)).toContain(
      "Deep house bass, 122 BPM 2.mp3",
    );
  });

  it("copies the project's file, or writes the audio if that file is gone", async () => {
    const { library } = await makeLibrary();
    const project = await makeTempDir();
    const sourceFile = path.join(project, "music.mp3");
    await writeFile(sourceFile, MP3);

    await library.keep({ ...bass, prompt: "From the project", sourceFile });
    await rm(sourceFile);
    await library.keep({ ...bass, prompt: "Project closed", sourceFile });

    const entries = await library.list();
    expect(entries).toHaveLength(2);
    for (const { absolutePath } of entries) {
      expect(new Uint8Array(await readFile(absolutePath))).toEqual(MP3);
    }
  });

  it("makes a safe file name from any prompt", async () => {
    const { folder, library } = await makeLibrary();
    await library.keep({ ...bass, prompt: `../../a/b: "c"\n${"long ".repeat(50)}` });
    await library.keep({ ...bass, prompt: "..." });

    const names = (await library.list()).map(({ relativePath }) => relativePath);
    expect(names).toContain("Generated audio.mp3");
    for (const name of names) {
      expect(name).not.toMatch(/[/\\:"\n]/);
      expect(name.length).toBeLessThan(70);
    }
    expect(names).toContainEqual(expect.stringMatching(/ long\.mp3$/));
    expect(await readdir(folder)).toEqual(["Generated"]);
  });

  it("still lists audio whose details are damaged, and drops audio that was deleted", async () => {
    const { folder, library } = await makeLibrary();
    await library.keep(bass);
    await library.keep({ ...bass, prompt: "Deleted" });
    const generated = path.join(folder, "Generated");
    await rm(path.join(generated, "Deleted.mp3"));
    await writeFile(path.join(generated, ".Deep house bass, 122 BPM.mp3.json"), "not JSON");

    const entries = await library.list();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ name: "Deep house bass", generated: { providerId: null } });
  });

  it("finds the length of audio that was kept without one", async () => {
    const { folder, library } = await makeLibrary();
    const wavOf = (seconds: number) => {
      const bytes = seconds * 16_000;
      const wav = Buffer.alloc(44 + bytes);
      wav.write("RIFF", 0);
      wav.writeUInt32LE(36 + bytes, 4);
      wav.write("WAVEfmt ", 8);
      wav.writeUInt32LE(16, 16);
      wav.writeUInt16LE(1, 20);
      wav.writeUInt16LE(1, 22);
      wav.writeUInt32LE(8_000, 24);
      wav.writeUInt32LE(16_000, 28);
      wav.writeUInt16LE(2, 32);
      wav.writeUInt16LE(16, 34);
      wav.write("data", 36);
      wav.writeUInt32LE(bytes, 40);
      return wav;
    };
    await library.keep({ ...bass, audio: wavOf(1) });
    await writeFile(path.join(folder, "Generated", "broken.wav"), "not audio");
    const lengths = (await library.list()).map(({ name, generated }) => [name, generated?.durationMs]);
    expect(Object.fromEntries(lengths)).toEqual({ "Deep house bass": 1000, Broken: null });

    // The next one from the same prompt takes the name of a deleted file.
    await rm(path.join(folder, "Generated", "Deep house bass, 122 BPM.wav"));
    await library.keep({ ...bass, audio: wavOf(2) });
    expect((await library.list())[0]?.generated?.durationMs).toBe(2000);
  });

  it("lists both the chosen folder and the default one", async () => {
    const [chosen, fallback] = [await makeTempDir(), await makeTempDir()];
    for (const folder of [chosen, fallback]) {
      await mkdir(path.join(folder, "Generated"));
      await writeFile(path.join(folder, "Generated", `${path.basename(folder)}.mp3`), MP3);
    }
    const library = new GeneratedLibrary(
      { prepare: async () => chosen, locations: async () => [chosen, fallback] },
      vi.fn(),
    );
    await expect(library.list()).resolves.toHaveLength(2);
  });

  it("lists nothing when its folder can't be read, so other samples still work", async () => {
    const { folder, library } = await makeLibrary();
    await writeFile(path.join(folder, "Generated"), "in the way");
    await expect(library.list()).resolves.toEqual([]);
    await expect(library.readFile("some other sample")).resolves.toBeNull();
  });

  it("reports a failure, and keeps the next one", async () => {
    const { folder, library } = await makeLibrary();
    await writeFile(path.join(folder, "Generated"), "in the way");
    await expect(library.keep(bass)).rejects.toThrow();
    await rm(path.join(folder, "Generated"));
    await library.keep(bass);
    await expect(library.list()).resolves.toHaveLength(1);
  });
});
