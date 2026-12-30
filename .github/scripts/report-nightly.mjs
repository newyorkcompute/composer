/**
 * Opens one GitHub issue when a nightly run fails, adds later failed nights to it, and closes it
 * after a good one. When all that went wrong is that GitHub had no free Mac, it tries again first.
 */

import { execFileSync } from "node:child_process";
import { setTimeout } from "node:timers/promises";

const { GITHUB_REPOSITORY, RUN_ID } = process.env;
const TITLE = "The nightly check failed";
const AUTHOR = "github-actions[bot]";
const ASSIGNEE = "siddharthkul";

const POLL_MS = 60_000;
/** A Mac job waits up to 15 minutes for a machine and may run for 10, one after the other. */
const RETRY_LIMIT_MS = 50 * 60_000;

function api(path, { method = "GET", body } = {}) {
  const args = ["api", "--method", method, `repos/${GITHUB_REPOSITORY}/${path}`];
  if (body) args.push("--input", "-");
  const output = execFileSync("gh", args, { encoding: "utf8", input: body && JSON.stringify(body) });
  return output ? JSON.parse(output) : null;
}

function readNight() {
  const run = api(`actions/runs/${RUN_ID}`);
  const { jobs } = api(`actions/runs/${RUN_ID}/jobs?per_page=100`);
  return {
    run,
    passed: jobs.filter(({ conclusion }) => conclusion === "success"),
    failed: jobs.filter(({ conclusion }) => !["success", "skipped"].includes(conclusion)),
  };
}

/** GitHub cancels a job that got no machine within 15 minutes. It never started a step. */
const gotNoMachine = ({ conclusion, runner_id: runner, steps }) =>
  conclusion === "cancelled" && !runner && steps.length === 0;

/** A run that a person cancelled counts as cancelled, and isn't tried again. */
const canTryAgain = ({ run, failed }) =>
  run.run_attempt === 1 && run.conclusion === "failure" && failed.length > 0 && failed.every(gotNoMachine);

async function tryAgain(night) {
  api(`actions/runs/${RUN_ID}/rerun-failed-jobs`, { method: "POST" });
  const deadline = Date.now() + RETRY_LIMIT_MS;
  while (Date.now() < deadline) {
    await setTimeout(POLL_MS);
    try {
      const next = readNight();
      if (next.run.run_attempt > 1 && next.run.status === "completed") return next;
    } catch (error) {
      // GitHub didn't answer this once. The jobs still run.
      console.error(error);
    }
  }
  return night;
}

function describeWithoutStep(job) {
  if (gotNoMachine(job)) return "GitHub had no free machine, so nothing was checked";
  return job.steps.length === 0 ? "GitHub didn't start it. Its page says why." : job.conclusion;
}

function describe({ run, failed }) {
  const lines = failed.map((job) => {
    const steps = job.steps.filter(({ conclusion }) => conclusion === "failure").map(({ name }) => name);
    return `- [${job.name}](${job.html_url}): ${steps.join(", ") || describeWithoutStep(job)}`;
  });
  const date = run.created_at.slice(0, 10);
  return [`[Run of ${date}](${run.html_url}) on ${run.head_sha}:`, "", ...lines].join("\n");
}

/** An older night that a person ran again says nothing about a later failure. */
function isLatest({ run }) {
  const { workflow_runs: runs } = api(`actions/workflows/${run.workflow_id}/runs?event=schedule&per_page=1`);
  return runs[0].id === run.id;
}

function report(night) {
  const issues = api(`issues?state=open&creator=${encodeURIComponent(AUTHOR)}&per_page=100`);
  const issue = issues.find(({ title }) => title === TITLE);
  if (night.failed.length > 0) {
    const text = describe(night);
    if (issue) return api(`issues/${issue.number}/comments`, { method: "POST", body: { body: text } });
    const body = `${text}\n\nThis closes by itself after the next good night.`;
    return api("issues", { method: "POST", body: { title: TITLE, body, assignees: [ASSIGNEE] } });
  }
  // A night without new code checks nothing, so it says nothing about the failure.
  const checked = night.passed.some(({ name }) => name === "verify-all");
  if (!issue || !checked || !isLatest(night)) return null;
  api(`issues/${issue.number}/comments`, {
    method: "POST",
    body: { body: `Passed in the [next run](${night.run.html_url}).` },
  });
  return api(`issues/${issue.number}`, { method: "PATCH", body: { state: "closed" } });
}

let night = readNight();
if (canTryAgain(night)) {
  try {
    night = await tryAgain(night);
  } catch (error) {
    // The report matters more than the second try.
    console.error(error);
  }
}
report(night);
