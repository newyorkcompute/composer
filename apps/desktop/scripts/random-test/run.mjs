/* global Buffer, console, process */

/**
 * Uses the packaged app at random with Bombadil, and checks the rules in composer.spec.ts.
 * Run it with `npm run test:random`. Add the path of a recording to repeat that run.
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { setTimeout } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import toneMidi from "@tonejs/midi";
import { build } from "vite";

import { addNativeEngine, desktopRoot, packagedExecutable, withComposer } from "../composer-app/app.mjs";
import { dropFile, find, pointAt, press } from "../composer-app/controls.mjs";
import { LOOP_FILE, SONG_FILE } from "../ui-audit/fixtures.mjs";
import { readContent } from "./read-content.ts";

const APPS = 2;
const SECONDS = process.env.RANDOM_TEST_SECONDS ?? "240";
/** Our own exit code, beside Bombadil's. */
const LOST_WORK = -1;
const REASONS = new Map([
  [2, "a rule was broken"],
  [LOST_WORK, "no rule was broken, but the copy for after a crash is not the song"],
]);
const SAVE_TIMEOUT_MS = 15_000;

/** Four long chords, for what the piano roll does with chords. */
function chordSong() {
  const midi = new toneMidi.Midi();
  const track = midi.addTrack();
  track.name = "Chords";
  for (const [bar, root] of [60, 57, 53, 55].entries()) {
    for (const step of [0, 4, 7]) track.addNote({ midi: root + step, time: bar * 2, duration: 1.9 });
  }
  return { name: "Chords.mid", type: "audio/midi", bytes: Buffer.from(midi.toArray()) };
}

/** A Mac without a keyboard. GitHub's machines have no MIDI at all, so recording notes would fail there. */
const connectNoKeyboard = (page) =>
  page.evaluate(() => {
    navigator.requestMIDIAccess = async () => ({ inputs: new Map() });
  });

/** Random clicks rarely get as far as a section, a group, a shared effect or automation. */
async function arrange(page) {
  await press(page, "button", "Add section at playhead marker. Right-click the section lane to add at a specific bar.");
  await page.waitForSelector(find("textbox", "Section name"));
  await page.keyboard.press("Enter");
  await press(page, "button", "Add track or import");
  await press(page, "menuitem", "Group tracks…");
  await page.waitForSelector("[role=dialog] [role=checkbox]");
  for (const checkbox of (await page.$$("[role=dialog] [role=checkbox]")).slice(0, 2)) await checkbox.click();
  await press(page, "button", "Create group");
  await press(page, "button", "Add track or import");
  await press(page, "menuitem", "Shared reverb");
  await press(page, "button", "Keys FX 0 on");
  await press(page, "button", "Add device");
  await press(page, "menuitem", "Filter");
  await press(page, "button", "Master automation");
  await press(page, "button", "Fade out the song");
  await page.keyboard.press("Escape");
  // Opens the piano roll.
  await pointAt(page, '.editor-clip[aria-label*="Chords"]', { count: 2 });
}

/** Composer keeps this copy of an unsaved song, to bring it back after a crash. */
async function checkRecoveryCopy(page, userData) {
  const folder = path.join(userData, "recovery");
  const file = path.join(folder, "project.composer");
  const readSong = () =>
    page.evaluate(`(({ store }) => ({ song: store.committed, revision: store.contentRevision }))((${readContent})(document))`);
  // Undone back to the start, so there is nothing to bring back.
  if ((await readSong()).revision === 0) return;

  // The window saves it a moment after an edit, and never writes what is only shown.
  const changesOf = async () => {
    const { song } = await readSong();
    // Right after a redo from the start, the copy is not there yet.
    const { project } = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
    const shown = { selection: null, removedTakeAssets: null };
    return { saved: { ...project, ...shown }, song: { ...song, ...shown } };
  };
  const deadline = Date.now() + SAVE_TIMEOUT_MS;
  let copy = await changesOf();
  while (!isDeepStrictEqual(copy.saved, copy.song) && Date.now() < deadline) {
    await setTimeout(500);
    copy = await changesOf();
  }
  assert.deepEqual(copy.saved, copy.song);

  const files = JSON.stringify(copy.song).match(/assets\/[^"]+/g) ?? [];
  const missing = [...new Set(files)].filter((asset) => !fs.existsSync(path.join(folder, asset)));
  assert.deepEqual(missing, [], "audio files are gone");
}

const recording = process.argv[2];
const reportDir = path.join(desktopRoot, "random-test-report");
/** A new run clears the report. A repeat doesn't, because its recording is often in there. */
const outputDir = recording ? path.join(reportDir, "repeat") : reportDir;
const bombadil = path.join(desktopRoot, "../../node_modules/.bin/bombadil");
const specification = path.join(outputDir, "composer.spec.js");

/** Bombadil can't follow the imports of our packages, so it gets one file. */
async function bundleSpecification() {
  await build({
    configFile: false,
    logLevel: "warn",
    build: {
      outDir: outputDir,
      emptyOutDir: false,
      minify: false,
      lib: {
        entry: path.join(import.meta.dirname, "composer.spec.ts"),
        formats: ["es"],
        fileName: () => path.basename(specification),
      },
      rolldownOptions: { external: /^@antithesishq\/bombadil/ },
    },
  });
}

/** Runs Bombadil in a new window with a short song in it, and returns its exit code. */
async function explore(name, options) {
  const profile = path.join(outputDir, `${name}-projects`);
  let userData;
  return withComposer(
    async (page) => {
      await connectNoKeyboard(page);
      await dropFile(page, LOOP_FILE, "start");
      await page.waitForSelector(find("group", "Loop track"));
      await dropFile(page, SONG_FILE, "start");
      await page.waitForSelector(find("group", "Keys track"));
      await dropFile(page, chordSong(), "start");
      await page.waitForSelector(find("group", "Chords track"));
      await arrange(page);
      // The chat costs money, so it stays closed.
      if (await page.$(find("button", "Hide Composer"))) await press(page, "button", "Hide Composer");

      const logFile = path.join(outputDir, `${name}.log`);
      const log = fs.openSync(logFile, "w");
      const child = spawn(
        bombadil,
        [
          "browser",
          "test-external",
          "--remote-debugger",
          new URL(page.browser().wsEndpoint()).origin.replace("ws:", "http:"),
          "--output-path",
          path.join(outputDir, `${name}.trace`),
          ...options,
          page.url(),
          specification,
        ],
        { stdio: ["ignore", log, log] },
      );
      const [code] = await once(child, "close");
      fs.closeSync(log);
      if (code !== 0) return code;
      try {
        await checkRecoveryCopy(page, userData);
      } catch (error) {
        fs.appendFileSync(logFile, `\n${error.message}\n`);
        return LOST_WORK;
      }
      return code;
    },
    {
      // Recording needs a microphone. This one beeps.
      extraArgs: ["--use-fake-device-for-media-stream"],
      // Keeps Composer from making its folder in the real Music folder.
      seedProfile: (directory) => {
        userData = directory;
        fs.writeFileSync(
          path.join(directory, "projects-folder.json"),
          JSON.stringify({ version: 1, path: profile }),
        );
      },
    },
  );
}

/** The steps before the first broken rule, and what Bombadil says about it. */
function summarize(log) {
  const lines = log.split("\n").map((line) => line.slice(0, 300));
  const broken = lines.findIndex((line) => line.endsWith("was violated:"));
  if (broken === -1) return lines.slice(-30).join("\n");
  return lines.slice(Math.max(0, broken - 25), broken + 40).join("\n");
}

fs.rmSync(outputDir, { recursive: true, force: true });
fs.mkdirSync(outputDir, { recursive: true });
await bundleSpecification();
await addNativeEngine(packagedExecutable());

const runs = recording
  ? [explore("repeat", ["--reproduce", path.resolve(recording)])]
  : Array.from({ length: APPS }, (_, index) =>
      explore(`run-${index + 1}`, [
        "--time-limit",
        `${SECONDS}s`,
        "--exit-on-violation",
        "--no-screenshots",
      ]),
    );

const codes = await Promise.all(runs);
for (const [index, code] of codes.entries()) {
  const name = recording ? "repeat" : `run-${index + 1}`;
  const log = fs.readFileSync(path.join(outputDir, `${name}.log`), "utf8");
  if (code === 0) {
    console.log(`${name}: no rule was broken.`);
    continue;
  }
  const reason = REASONS.get(code) ?? `Bombadil stopped with code ${code}`;
  console.log(`${name}: ${reason}.\n\n${summarize(log)}\n`);
}
console.log(`Recordings and logs: ${outputDir}`);
process.exit(codes.every((code) => code === 0) ? 0 : 1);
