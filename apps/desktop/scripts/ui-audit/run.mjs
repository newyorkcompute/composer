/* global console, process */

/**
 * Audits the packaged app with axe and Lighthouse, one scene at a time.
 * Run it with `npm run audit:ui`. See .agents/skills/ui-audit/SKILL.md.
 */

import { fork } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { addNativeEngine, desktopRoot, packagedExecutable } from "../composer-app/app.mjs";
import { ACCEPTED } from "./accepted.mjs";
import { installPlugin } from "./plugin-home.mjs";
import { SCENES } from "./scenes.mjs";

const ALL_APPEARANCES = ["dark", "light"];
const ALL_SCENE_IDS = SCENES.map(({ id }) => id);

/**
 * Appearances and scenes named on the command line. Naming none of a kind means all of it.
 * `1/2` is the first half of the scenes, for splitting them between computers.
 */
const isShare = (name) => /^\d+\/\d+$/.test(name);
const names = process.argv.slice(2).filter((name) => !isShare(name));
const [part, parts] = (process.argv.slice(2).find(isShare) ?? "1/1").split("/").map(Number);
if (part < 1 || part > parts) throw new Error(`There is no part ${part} of ${parts}.`);
const unknown = names.filter((name) => ![...ALL_APPEARANCES, ...ALL_SCENE_IDS].includes(name));
if (unknown.length > 0) throw new Error(`No appearance or scene is named ${unknown.join(", ")}.`);

const namesScenes = names.some((name) => ALL_SCENE_IDS.includes(name));
const askedIds = namesScenes ? ALL_SCENE_IDS.filter((id) => names.includes(id)) : ALL_SCENE_IDS;
const sceneIds = askedIds.slice(
  Math.floor(((part - 1) * askedIds.length) / parts),
  Math.floor((part * askedIds.length) / parts),
);
const isPartial = namesScenes || parts > 1;
const namedAppearances = ALL_APPEARANCES.filter((appearance) => names.includes(appearance));
const appearances = namedAppearances.length > 0 ? namedAppearances : ALL_APPEARANCES;

const outputDir = path.join(desktopRoot, "ui-audit-report");

/** Without `sceneIds` it times the app's load. */
async function audit(appearance, sceneIds) {
  const child = fork(
    path.join(import.meta.dirname, "audit-scenes.mjs"),
    [JSON.stringify({ appearance, sceneIds, outputDir })],
  );
  let results;
  child.once("message", (message) => {
    results = message;
  });
  await once(child, "close");
  if (!results) throw new Error(`The audit in ${appearance} stopped. Its error is above.`);
  return results;
}

/**
 * Splits the scenes between apps, and runs one app per processor core at a time. All at once,
 * they would run out of the few ports that Composer tries for its MCP server.
 */
async function auditScenes() {
  const cores = os.availableParallelism();
  const apps = Math.max(1, Math.floor(cores / appearances.length));
  const needsOwnApp = (id) => SCENES.some((scene) => scene.id === id && scene.ownAppEnv);
  const sharedIds = sceneIds.filter((id) => !needsOwnApp(id));
  const share = Math.ceil(sharedIds.length / apps);
  const groups = [
    ...Array.from({ length: Math.min(apps, sharedIds.length) }, (_, index) =>
      sharedIds.slice(index * share, (index + 1) * share),
    ).filter((ids) => ids.length > 0),
    ...sceneIds.filter(needsOwnApp).map((id) => [id]),
  ];
  // The shared apps have the most scenes, so they start first.
  const waiting = groups.flatMap((ids) => appearances.map((appearance) => ({ appearance, ids })));
  const results = [];
  const auditWaiting = async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      results.push(...(await audit(next.appearance, next.ids)));
    }
  };
  await Promise.all(Array.from({ length: cores }, auditWaiting));
  return results;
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
  // Some scenes were left out, so an entry without a match may still be needed.
  if (isPartial) return lines;
  const seen = new Set(results.flatMap(({ accepted }) => accepted));
  for (const [index, entry] of ACCEPTED.entries()) {
    if (seen.has(index)) continue;
    lines.push(`- Nothing matches the accepted ${entry.rule ?? entry.audit} entry. Remove it.`);
  }
  return lines;
}

fs.rmSync(outputDir, { recursive: true, force: true });
fs.mkdirSync(outputDir, { recursive: true });

if (SCENES.some(({ id, needsPlugin }) => needsPlugin && sceneIds.includes(id))) {
  await installPlugin();
  await addNativeEngine(packagedExecutable());
}

const results = await auditScenes();
// Timed on its own, so nothing slows it down. Colors do not affect it, so once is enough.
if (!namesScenes && part === 1) results.push(...(await audit(appearances[0])));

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
