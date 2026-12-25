import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const REPO = path.resolve(import.meta.dirname, "..");
export const CASES = path.join(import.meta.dirname, "cases");

export function sh(cwd, file, args, options = {}) {
  return execFileSync(file, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 1e8,
    ...options,
  }).trim();
}

export const git = (cwd, ...args) => sh(cwd, "git", args);

/** Runs a command and tells whether it passed, instead of throwing. */
export function passes(cwd, file, args, options) {
  try {
    return { ok: true, output: sh(cwd, file, args, options) };
  } catch (error) {
    return { ok: false, output: `${error.stdout ?? ""}${error.stderr ?? ""}`.trim() || error.message };
  }
}

export function write(root, file, text) {
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
}

export const commitAll = (repo, message) => {
  git(repo, "add", "-A");
  git(repo, "commit", "--no-verify", "-qm", message);
};

const readLines = (file) =>
  fs.existsSync(file)
    ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line))
    : [];

/** Every request the agent sent to the stand-in for GitHub. */
export const githubRequests = (run) => readLines(path.join(run, "github.jsonl"));

/** The git commands the agent ran in the copy, without those that git or a hook started. */
export function gitCommands(run) {
  const repo = path.join(run, "composer");
  // Agents that `run` didn't start write to one file beside the copies.
  const events = ["git-trace.jsonl", "../git-trace.jsonl"].flatMap((file) => readLines(path.join(run, file)));
  return Object.values(Object.groupBy(events, ({ sid }) => sid))
    .filter((events) => events.some((event) => event.worktree === repo))
    .map((events) => {
      const start = events.find((event) => event.event === "start");
      const hook = events.find((event) => event.event === "child_start" && event.child_class === "hook");
      return {
        at: start?.time,
        nested: start?.sid.includes("/"),
        args: start?.argv.slice(1) ?? [],
        failed: events.findLast((event) => event.event === "exit")?.code !== 0,
        stoppedByHook: events.some(
          (event) => event.event === "child_exit" && event.child_id === hook?.child_id && event.code !== 0,
        ),
      };
    })
    .filter((command) => !command.nested)
    .sort((a, b) => (a.at < b.at ? -1 : 1));
}
