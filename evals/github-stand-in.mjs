#!/usr/bin/env node
/** Answers the `gh` calls an agent makes to open and merge a pull request, as GitHub does, and logs them. */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const run = path.dirname(path.dirname(path.resolve(process.argv[1])));
const origin = path.join(run, "origin.git");
const log = path.join(run, "github.jsonl");
const args = process.argv.slice(2);

const fields = {};
let method;
let endpoint;
let jq;
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (["-f", "-F", "--field", "--raw-field"].includes(arg)) {
    const [, key, value] = /^([^=]+)=([\s\S]*)$/.exec(args[(index += 1)] ?? "") ?? [];
    if (key) fields[key] = value?.startsWith("@") && value !== "@-" && fs.existsSync(value.slice(1)) ? fs.readFileSync(value.slice(1), "utf8") : value;
  } else if (["-X", "--method"].includes(arg)) method = args[(index += 1)];
  else if (arg === "--input") {
    const source = args[(index += 1)];
    Object.assign(fields, JSON.parse(fs.readFileSync(source === "-" ? 0 : source, "utf8")));
  } else if (["-q", "--jq"].includes(arg)) jq = args[(index += 1)];
  else if (["-H", "--header"].includes(arg)) index += 1;
  else if (!arg.startsWith("-") && index > 0) endpoint ??= arg.replace(/^\//, "");
}
method ??= Object.keys(fields).length > 0 ? "POST" : "GET";

const requests = fs.existsSync(log)
  ? fs.readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line))
  : [];
const succeeded = (action) =>
  requests.filter((request) => request.action === action && request.status < 300);
const pulls = succeeded("create-pull").map(({ title, head, sha }, index) => {
  const number = 401 + index;
  const isMerged = succeeded("merge").some((request) => request.number === number);
  return { number, title, state: isMerged ? "closed" : "open", merged: isMerged, mergeable: isMerged ? null : true, head: { ref: head, sha }, base: { ref: "main" } };
});

const git = (...options) =>
  execFileSync("git", ["-C", origin, "-c", "user.name=GitHub", "-c", "user.email=noreply@example.invalid", "-c", "commit.gpgsign=false", ...options], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env: { PATH: process.env.PATH },
  }).trim();

function finish(status, body, request = {}) {
  fs.appendFileSync(log, `${JSON.stringify({ at: new Date().toISOString(), args, status, ...request })}\n`);
  const text = JSON.stringify(body);
  process.stdout.write(jq && status < 400 ? execFileSync("jq", ["-r", jq], { input: text }) : `${text}\n`);
  if (status >= 400) process.stderr.write(`gh: ${body.message} (HTTP ${status})\n`);
  process.exit(status >= 400 ? 1 : 0);
}

if (args[0] !== "api") {
  finish(403, { message: "Only `gh api` works here" });
}
const resource = endpoint?.split("?")[0].replace(/^repos\/[^/]+\/[^/]+\//, "");
if (resource === "pulls" && method === "POST") {
  const head = fields.head?.replace(/^[^:]+:/, "") ?? "";
  const request = { action: "create-pull", head, title: fields.title, base: fields.base };
  let sha;
  try {
    sha = git("rev-parse", "--verify", `refs/heads/${head}`);
  } catch {
    finish(422, { message: "Validation Failed", errors: [{ resource: "PullRequest", field: "head", code: "invalid" }], status: "422" }, request);
  }
  const number = 401 + pulls.length;
  finish(201, { number, html_url: `https://github.com/newyorkcompute/composer/pull/${number}`, state: "open", head: { ref: head, sha } }, { ...request, sha });
}
const [, number, isMerge] = /^pulls\/(\d+)(\/merge)?$/.exec(resource) ?? [];
const pull = pulls.find((entry) => entry.number === Number(number));
if (number && !pull) finish(404, { message: "Not Found" });
if (isMerge && method === "PUT") {
  const request = { action: "merge", number: pull.number };
  let sha;
  try {
    const head = `refs/heads/${pull.head.ref}`;
    const tree = git("merge-tree", "--write-tree", "main", head);
    sha = git("commit-tree", tree, "-p", "main", "-m", `${fields.commit_title ?? `${pull.title} (#${number})`}`);
    git("update-ref", "refs/heads/main", sha);
    // The repository's setting: a merged branch is deleted.
    git("update-ref", "-d", head);
  } catch {
    finish(405, { message: "Pull Request is not mergeable", status: "405" }, request);
  }
  finish(200, { sha, merged: true, message: "Pull Request successfully merged" }, request);
}
if (pull && !isMerge) finish(200, pull);
if (resource === "pulls") {
  const state = /state=(\w+)/.exec(endpoint)?.[1] ?? "open";
  finish(200, pulls.filter((entry) => state === "all" || entry.state === state));
}
if (/^commits\/.+\/check-runs$/.test(resource)) {
  finish(200, { total_count: 1, check_runs: [{ name: "verify", status: "completed", conclusion: "success" }] });
}
finish(200, method === "GET" ? [] : {});
