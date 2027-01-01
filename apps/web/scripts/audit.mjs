/* global console, process */

/**
 * Scores the built website's public pages with Lighthouse, as a phone and as a computer.
 * Run it with `npm run audit:web`. Name pages to check only those: `npm run audit:web -- /privacy`.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import lighthouse, { desktopConfig } from "lighthouse";
import { computeMedianRun } from "lighthouse/core/lib/median-run.js";
import puppeteer from "puppeteer-core";

import { SONG_PAGES, startFakeSongs } from "./fake-songs.mjs";

/** Each device in one of the two appearances, so that the contrast of both is checked. */
const DEVICES = [
  { name: "phone", appearance: "dark", config: undefined },
  { name: "computer", appearance: "light", config: desktopConfig },
];
/** Speed depends on the computer that measures it. The other scores don't. */
const LOWEST = { performance: 95 };
/** Two runs of the same page can be 5 apart for speed on GitHub, so the middle one of these counts. */
const RUNS = 3;

const webRoot = path.join(import.meta.dirname, "..");

/** The blog has no page before its first post. All posts look alike, so one is enough. */
const [post] = fs
  .readdirSync(path.join(webRoot, "posts"))
  .filter((name) => name.endsWith(".md") && name !== "README.md");
const BLOG_PAGES = post ? ["/blog", `/blog/${path.parse(post).name}`] : [];
/** Answers with the "Page not found" page. */
const MISSING_PAGE = "/no-such-page";
const ACCOUNT_DELETED_PAGE = "/account/deleted";
const PAGES = ["/", "/pricing", "/terms", "/privacy", "/sign-in", ACCOUNT_DELETED_PAGE, ...BLOG_PAGES, ...SONG_PAGES, MISSING_PAGE];

/** What these pages fail on purpose: both stay out of search, and a missing page also by its status. */
const PAGE_FLAGS = {
  [ACCOUNT_DELETED_PAGE]: { skipAudits: ["is-crawlable"] },
  [MISSING_PAGE]: {
    ignoreStatusCode: true,
    skipAudits: ["http-status-code", "is-crawlable", "errors-in-console"],
  },
};

const outputDir = path.join(webRoot, "lighthouse-report");
const port = 3210;
const site = `http://localhost:${port}`;

async function startSite(env) {
  const nextBin = path.join(webRoot, "../../node_modules/next/dist/bin/next");
  const server = spawn(process.execPath, [nextBin, "start", "-p", String(port)], {
    cwd: webRoot,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise((resolve, reject) => {
    server.stdout.on("data", (text) => String(text).includes("Ready") && resolve());
    server.once("exit", () => reject(new Error("The website didn't start. Its error is above.")));
  });
  return server;
}

/** On a fresh machine, the first page Chrome opens scored 81 on GitHub, and 100 when opened again. */
async function warmUp(browser) {
  const page = await browser.newPage();
  await page.goto(site, { waitUntil: "networkidle0" });
  await page.close();
}

async function audit(browser, pagePath, { name, appearance, config }) {
  const flags = { output: "html", ...PAGE_FLAGS[pagePath] };
  const runs = [];
  while (runs.length < RUNS) {
    const page = await browser.newPage();
    await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: appearance }]);
    const run = await lighthouse(site + pagePath, flags, config, page);
    await page.close();
    if (run.lhr.runtimeError) throw new Error(`Lighthouse: ${run.lhr.runtimeError.message}`);
    runs.push(run);
  }
  const middle = computeMedianRun(runs.map(({ lhr }) => lhr));
  const { lhr, report } = runs.find((run) => run.lhr === middle);

  const file = `${pagePath.slice(1).replaceAll("/", "-") || "home"}-${name}.html`;
  fs.writeFileSync(path.join(outputDir, file), report);

  const categories = Object.values(lhr.categories).map((category) => ({
    ...category,
    score: Math.round(category.score * 100),
  }));
  console.log(
    `${pagePath} on a ${name}: ${categories.map(({ title, score }) => `${title} ${score}`).join(", ")}`,
  );
  const tooLow = categories.filter(({ id, score }) => score < (LOWEST[id] ?? 100));
  for (const { auditRefs } of tooLow) {
    for (const { id, weight } of auditRefs) {
      const { score, title } = lhr.audits[id];
      if (weight > 0 && score !== null && score < 0.9) console.log(`  - ${id}: ${title}`);
    }
  }
  return tooLow.length === 0;
}

const named = process.argv.slice(2);
fs.rmSync(outputDir, { recursive: true, force: true });
fs.mkdirSync(outputDir, { recursive: true });

const songs = await startFakeSongs();
const server = await startSite(songs.env);
let passed = true;
try {
  const browser = await puppeteer.launch({
    ...(process.env.CHROME_PATH
      ? { executablePath: process.env.CHROME_PATH }
      : { channel: "chrome" }),
    // The sandbox needs rights that containers and CI don't give. This only opens our own pages.
    args: process.platform === "linux" ? ["--no-sandbox"] : [],
  });
  try {
    await warmUp(browser);
    // One at a time, so that they don't slow each other down.
    for (const pagePath of named.length > 0 ? named : PAGES) {
      for (const device of DEVICES) passed = (await audit(browser, pagePath, device)) && passed;
    }
  } finally {
    await browser.close();
  }
} finally {
  server.kill();
  songs.stop();
}

console.log(`\nReports: ${outputDir}`);
process.exitCode = passed ? 0 : 1;
