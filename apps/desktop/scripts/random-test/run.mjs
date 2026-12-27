/* global console, process */

/**
 * Uses the packaged app at random with Bombadil, and checks the rules in composer.spec.ts.
 * Run it with `npm run test:random`. Add the path of a recording to repeat that run.
 */

import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { build } from "vite";

import { desktopRoot, withComposer } from "../composer-app/app.mjs";
import { dropFile, find, press } from "../composer-app/controls.mjs";
import { LOOP_FILE, SONG_FILE } from "../ui-audit/fixtures.mjs";

const APPS = 2;
const SECONDS = process.env.RANDOM_TEST_SECONDS ?? "240";
/** Bombadil's exit code when a rule was broken. */
const BROKEN_RULE = 2;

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
  return withComposer(
    async (page) => {
      await dropFile(page, LOOP_FILE, "start");
      await page.waitForSelector(find("group", "Loop track"));
      await dropFile(page, SONG_FILE, "start");
      await page.waitForSelector(find("group", "Keys track"));
      // The chat costs money, so it stays closed.
      if (await page.$(find("button", "Hide Composer"))) await press(page, "button", "Hide Composer");

      const log = fs.openSync(path.join(outputDir, `${name}.log`), "w");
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
      return code;
    },
    {
      // Recording needs a microphone. This one beeps.
      extraArgs: ["--use-fake-device-for-media-stream"],
      // Keeps Composer from making its folder in the real Music folder.
      seedProfile: (directory) =>
        fs.writeFileSync(
          path.join(directory, "projects-folder.json"),
          JSON.stringify({ version: 1, path: profile }),
        ),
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
  const reason = code === BROKEN_RULE ? "a rule was broken" : `Bombadil stopped with code ${code}`;
  console.log(`${name}: ${reason}.\n\n${summarize(log)}\n`);
}
console.log(`Recordings and logs: ${outputDir}`);
process.exit(codes.every((code) => code === 0) ? 0 : 1);
