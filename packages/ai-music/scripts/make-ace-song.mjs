/**
 * Makes one song with ACE Music and saves it. Every run is a paid request, $0.15 in December 2026.
 *
 *   node --env-file=.env packages/ai-music/scripts/make-ace-song.mjs <song> <style> <lyrics.txt> [seconds]
 *
 * <song> is where to save it, without an extension. ACE Music picks FLAC or, if that fails, MP3.
 */
import { constants, existsSync } from "node:fs";
import { access, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { runnerImport } from "vite";

const [song, style, lyricsFile, seconds = "60"] = process.argv.slice(2);
const apiKey = process.env.ACE_MUSIC_API_KEY;
if (!song || !style || !lyricsFile || !(Number(seconds) > 0)) {
  throw new Error("Usage: make-ace-song.mjs <song> <style> <lyrics.txt> [seconds]");
}
if (!apiKey) throw new Error("Add ACE_MUSIC_API_KEY=<your key> to .env first.");
// A song that can't be saved is still paid for, so find that out first.
// The slash makes this fail for a file too.
await access(`${dirname(song)}/`, constants.W_OK | constants.X_OK);
for (const file of [`${song}.flac`, `${song}.mp3`]) {
  if (existsSync(file)) throw new Error(`${file} already exists. Pick another name.`);
}
const lyrics = (await readFile(lyricsFile, "utf8")).trim();
if (!lyrics) throw new Error(`${lyricsFile} is empty.`);

// Node can't load the package's TypeScript by itself, because its imports leave out ".ts".
const { module } = await runnerImport(fileURLToPath(new URL("../src/ace-music.ts", import.meta.url)), {
  configFile: false,
});

console.log("Asking ACE Music for the song. This usually takes up to a minute.");
const { audio, metadata } = await module.generateAceMusic(
  {
    requestId: crypto.randomUUID(),
    prompt: style,
    lyrics,
    forceInstrumental: false,
    musicLengthMs: Number(seconds) * 1000,
  },
  { apiKey, onCharge: () => console.log("ACE Music charged for one song.") },
);
const file = `${song}.${metadata.aceMusicOutputFormat === "audio/flac" ? "flac" : "mp3"}`;
await writeFile(file, audio, { flag: "wx" });
console.log(`Saved ${file} (task ${metadata.providerRequestId})`);
