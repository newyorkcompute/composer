/* global console, process */

/**
 * Audits the packaged app with axe and Lighthouse, one scene at a time.
 * Run it with `npm run audit:ui`. See .agents/skills/ui-audit/SKILL.md.
 */

import fs from "node:fs";
import path from "node:path";

import { desktopRoot, withComposer } from "../composer-app/app.mjs";
import { ACCEPTED_AUDITS, ACCEPTED_ELEMENTS } from "./accepted.mjs";
import { runAxe, runLighthouseLoad, runLighthouseSnapshot } from "./checks.mjs";
import { runDrawnContrast } from "./contrast.mjs";
import { LOOP_FILE } from "./fixtures.mjs";
import { SCENES } from "./scenes.mjs";

/** Every scene runs in each, or only in the one named on the command line. */
const APPEARANCES = process.argv[2] ? [process.argv[2]] : ["dark", "light"];
const MIN_PERFORMANCE = 90;
/** Long enough for the slowest entrance animation, so contrast is read at rest. */
const SETTLE_MS = 400;

const outputDir = path.join(desktopRoot, "ui-audit-report");

/** A sample folder on the profile, so the browser has rows to audit. */
function seedSampleLibrary(userDataDir) {
  const samples = path.join(userDataDir, "Samples");
  fs.mkdirSync(path.join(samples, "Drums"), { recursive: true });
  fs.writeFileSync(path.join(samples, "Drums", "Kick Loop.wav"), LOOP_FILE.bytes);
  fs.writeFileSync(
    path.join(userDataDir, "sample-library.json"),
    JSON.stringify({
      roots: [{ path: samples, name: "Samples", addedAt: new Date().toISOString() }],
    }),
  );
}

async function auditScene(page, scene, appearance) {
  const name = `${scene.id}-${appearance}`;
  await scene.open(page);
  await page.waitForSelector(scene.shows, { visible: true });
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
  await page.screenshot({ path: path.join(outputDir, `${name}.png`) });
  const contrast = await runDrawnContrast(page);
  const axe = await runAxe(page);
  const lighthouse = await runLighthouseSnapshot(page);
  // Lighthouse must have scored the surface, not the window after it closed.
  if (!(await page.$(scene.shows))) throw new Error("The surface closed during the audit.");
  fs.writeFileSync(path.join(outputDir, `${name}.html`), lighthouse.report);
  await scene.close?.(page);
  return {
    name,
    scores: lighthouse.scores,
    needsReview: axe.needsReview,
    problems: [...contrast.problems, ...axe.problems, ...lighthouse.problems],
    accepted: contrast.accepted.union(axe.accepted).union(lighthouse.accepted),
  };
}

async function auditLoad(page) {
  const { accepted, problems, report, scores } = await runLighthouseLoad(page);
  fs.writeFileSync(path.join(outputDir, "app-load.html"), report);
  if (scores.performance < MIN_PERFORMANCE) {
    problems.push(`Lighthouse performance is ${scores.performance}, below ${MIN_PERFORMANCE}`);
  }
  return { name: "app-load", scores, needsReview: 0, problems, accepted };
}

function summarize(results) {
  const rows = results.map(({ name, scores, problems, needsReview }) =>
    [
      name,
      scores.accessibility,
      scores["best-practices"],
      scores.performance ?? "",
      problems.length,
      needsReview,
    ].join(" | "),
  );
  return [
    "| Scene | Accessibility | Best practices | Performance | Problems | Needs a person |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows.map((row) => `| ${row} |`),
  ].join("\n");
}

function listProblems(results) {
  const scenesByProblem = Map.groupBy(
    results.flatMap(({ name, problems }) => problems.map((problem) => ({ name, problem }))),
    ({ problem }) => problem,
  );
  const lines = [...scenesByProblem].map(
    ([problem, found]) => `- ${problem}\n  In: ${found.map(({ name }) => name).join(", ")}`,
  );
  const seen = results.reduce((all, { accepted }) => all.union(accepted), new Set());
  for (const entry of [...ACCEPTED_ELEMENTS, ...ACCEPTED_AUDITS]) {
    if (seen.has(entry)) continue;
    lines.push(`- Nothing matches the accepted ${entry.rule ?? entry.audit} entry. Remove it.`);
  }
  return lines;
}

fs.rmSync(outputDir, { recursive: true, force: true });
fs.mkdirSync(outputDir, { recursive: true });

async function auditAppearance(appearance) {
  return withComposer(async (page) => {
    const audited = [];
    for (const scene of SCENES) {
      try {
        audited.push(await auditScene(page, scene, appearance));
      } catch (error) {
        throw new Error(`Scene ${scene.id} could not be audited in ${appearance}.`, { cause: error });
      }
    }
    // Colors do not affect the load time, so once is enough.
    if (appearance === APPEARANCES[0]) audited.push(await auditLoad(page));
    return audited;
  }, {
    seedProfile: (userDataDir) => {
      seedSampleLibrary(userDataDir);
      fs.writeFileSync(path.join(userDataDir, "appearance.json"), JSON.stringify({ appearance }));
    },
  });
}

const results = [];
for (const appearance of APPEARANCES) results.push(...(await auditAppearance(appearance)));

const problems = listProblems(results);
const summary = [
  summarize(results),
  problems.length > 0 ? problems.join("\n") : "No problems found.",
].join("\n\n");

console.log(summary);
console.log(`\nScreenshots and Lighthouse reports: ${outputDir}`);
fs.writeFileSync(path.join(outputDir, "summary.md"), `${summary}\n`);
if (process.env.GITHUB_STEP_SUMMARY) {
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
}
process.exit(problems.length > 0 ? 1 : 0);
