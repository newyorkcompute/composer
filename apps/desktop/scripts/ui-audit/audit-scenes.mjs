/* global process */

/**
 * Audits some scenes in one appearance, in an app of its own. run.mjs starts one of
 * these per share of the work, as a process, because Lighthouse keeps global state and
 * can't audit two windows at once. The results go back as a message.
 */

import fs from "node:fs";
import path from "node:path";

import { withComposer } from "../composer-app/app.mjs";
import { ACCEPTED } from "./accepted.mjs";
import { runAxe, runLighthouseLoad, runLighthouseSnapshot } from "./checks.mjs";
import { runDrawnContrast } from "./contrast.mjs";
import { LOOP_FILE, TAKES_PROJECT_FILE } from "./fixtures.mjs";
import { SCENES } from "./scenes.mjs";
import { startSilentProxy } from "./silent-proxy.mjs";
import { runVisibleControls } from "./visible-controls.mjs";

const MIN_PERFORMANCE = 90;
/** Long enough for the slowest entrance animation, so contrast is read at rest. */
const SETTLE_MS = 400;

const { appearance, sceneIds, outputDir } = JSON.parse(process.argv[2]);
const ownScene = SCENES.find(({ id, ownAppEnv }) => ownAppEnv && sceneIds?.includes(id));

/** Sample folders on the profile, one of them empty, so the browser has rows to audit. */
function seedSampleLibrary(userDataDir) {
  const samples = path.join(userDataDir, "Samples");
  const empty = path.join(userDataDir, "New recordings");
  fs.mkdirSync(path.join(samples, "Drums"), { recursive: true });
  fs.mkdirSync(empty);
  fs.writeFileSync(path.join(samples, "Drums", "Kick Loop.wav"), LOOP_FILE.bytes);
  fs.writeFileSync(
    path.join(userDataDir, "sample-library.json"),
    JSON.stringify({
      roots: [samples, empty].map((folder) => ({
        path: folder,
        name: path.basename(folder),
        addedAt: new Date().toISOString(),
      })),
    }),
  );
}

/** Audio that Composer generated in another project. */
function seedGeneratedAudio(userDataDir) {
  const projects = path.join(userDataDir, "Projects");
  fs.mkdirSync(path.join(projects, "Generated"), { recursive: true });
  fs.writeFileSync(path.join(projects, "Generated", "Warm pads.wav"), LOOP_FILE.bytes);
  fs.writeFileSync(
    path.join(userDataDir, "projects-folder.json"),
    JSON.stringify({ version: 1, path: projects }),
  );
}

/** A song that was open before, with a clip that combines two takes. */
function seedTakesSong(userDataDir) {
  const folder = path.join(userDataDir, "Takes.composer-project");
  const filePath = path.join(folder, "project.composer");
  fs.mkdirSync(path.join(folder, "assets"), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(TAKES_PROJECT_FILE));
  for (const take of [1, 2]) {
    fs.writeFileSync(path.join(folder, "assets", `take-${take}.wav`), LOOP_FILE.bytes);
  }
  fs.writeFileSync(
    path.join(userDataDir, "recent-projects.json"),
    JSON.stringify([{ name: "Takes", filePath, openedAt: new Date().toISOString() }]),
  );
}

function seedProfile(userDataDir) {
  if (ownScene?.hasTakesSong) seedTakesSong(userDataDir);
  seedSampleLibrary(userDataDir);
  seedGeneratedAudio(userDataDir);
  fs.writeFileSync(path.join(userDataDir, "appearance.json"), JSON.stringify({ appearance }));
}

/** The entries of ACCEPTED that covered a finding, as indexes that fit in a message. */
const indexesOf = (accepted) => [...accepted].map((entry) => ACCEPTED.indexOf(entry));

async function auditScene(page, scene, seenLooks) {
  const name = `${scene.id}-${appearance}`;
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
  await page.screenshot({ path: path.join(outputDir, `${name}.png`) });
  const contrast = await runDrawnContrast(page);
  const axe = await runAxe(page);
  const lighthouse = await runLighthouseSnapshot(page);
  const visibleControls = await runVisibleControls(page, seenLooks);
  // Lighthouse must have scored the surface, not the window after it closed.
  if (!(await page.$(scene.shows))) throw new Error("The surface closed during the audit.");
  fs.writeFileSync(path.join(outputDir, `${name}.html`), lighthouse.report);
  return {
    name,
    scores: lighthouse.scores,
    needsReview: axe.needsReview,
    problems: [...contrast.problems, ...axe.problems, ...lighthouse.problems, ...visibleControls],
    accepted: indexesOf(contrast.accepted.union(axe.accepted).union(lighthouse.accepted)),
  };
}

/** What an app opens to get to its scenes. Later scenes build on earlier ones. */
function scenesToOpen() {
  if (ownScene) return [ownScene];
  const shared = SCENES.filter(({ ownAppEnv }) => !ownAppEnv);
  return shared.slice(0, shared.findLastIndex(({ id }) => sceneIds.includes(id)) + 1);
}

async function auditScenes(page) {
  const audited = [];
  const seenLooks = new Set();
  for (const scene of scenesToOpen()) {
    try {
      // Later scenes build on this one, so it opens even when it isn't audited.
      await scene.open(page);
      await page.waitForSelector(scene.shows, { visible: true });
      if (sceneIds.includes(scene.id)) audited.push(await auditScene(page, scene, seenLooks));
      await scene.close?.(page);
    } catch (error) {
      throw new Error(`Scene ${scene.id} could not be audited in ${appearance}.`, { cause: error });
    }
  }
  return audited;
}

async function auditLoad(page) {
  const { accepted, problems, report, scores } = await runLighthouseLoad(page);
  fs.writeFileSync(path.join(outputDir, "app-load.html"), report);
  if (scores.performance < MIN_PERFORMANCE) {
    problems.push(`Lighthouse performance is ${scores.performance}, below ${MIN_PERFORMANCE}`);
  }
  return [{ name: "app-load", scores, needsReview: 0, problems, accepted: indexesOf(accepted) }];
}

process.send(
  await withComposer(sceneIds ? auditScenes : auditLoad, {
    seedProfile,
    isFirstLaunch: ownScene?.isFirstLaunch,
    isAfterUpdate: ownScene?.isAfterUpdate,
    // A microphone that beeps, for dictation.
    extraArgs: ["--use-fake-device-for-media-stream"],
    extraEnv: { ...(await startSilentProxy()), ...ownScene?.ownAppEnv },
  }),
);
process.disconnect();
