#!/usr/bin/env node
/** Runs coding agents on small jobs that agents have got wrong in this repository. See README.md. */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { CASES, commitAll, git, passes, REPO, sh } from "./lib.mjs";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    runs: { type: "string", default: "3" },
    parallel: { type: "string", default: "4" },
    instructions: { type: "string" },
    out: { type: "string", default: path.join(os.tmpdir(), "composer-evals") },
    model: { type: "string" },
  },
});
const [command, ...names] = positionals;
let ports = 0;
// The agents' files are what the evals test. The rest of the copy is the last commit.
const INSTRUCTION_FILES = [":(glob)**/AGENTS.md", ".agents"];
const instructionFiles = (cwd) =>
  git(cwd, "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...INSTRUCTION_FILES)
    .split("\0")
    .filter((file) => file && fs.existsSync(path.join(cwd, file)));

const cases = () =>
  fs.readdirSync(CASES).filter((name) => names.length === 0 || names.includes(name));
const loadCase = (name) => import(path.join(CASES, name, "case.mjs"));

/** Makes a copy of the repository with its own GitHub, so nothing an agent does leaves it. */
async function prepare(name, label) {
  const run = path.join(path.resolve(values.out), `${name}-${label}`);
  if (fs.existsSync(run)) throw new Error(`${run} exists. Pass another --out.`);
  const repo = path.join(run, "composer");
  const origin = path.join(run, "origin.git");
  fs.mkdirSync(path.join(run, "bin"), { recursive: true });
  sh(run, "git", ["init", "-q", "--bare", "-b", "main", origin]);
  sh(run, "git", ["init", "-q", "-b", "main", repo]);
  const files = path.join(run, "files.tar");
  git(REPO, "archive", "-o", files, "HEAD");
  sh(repo, "tar", ["-xf", files]);
  for (const file of instructionFiles(repo)) fs.rmSync(path.join(repo, file));
  if (values.instructions) {
    git(REPO, "archive", "-o", files, values.instructions, ...INSTRUCTION_FILES);
    sh(repo, "tar", ["-xf", files]);
  } else {
    for (const file of instructionFiles(REPO)) {
      fs.cpSync(path.join(REPO, file), path.join(repo, file), { verbatimSymlinks: true });
    }
  }
  fs.rmSync(files);
  // The jobs' answers.
  fs.rmSync(path.join(repo, "evals"), { recursive: true, force: true });
  // Links instead of copies: the packages take 900 MB.
  for (const folder of ["node_modules", "apps/desktop/node_modules"]) {
    // npm only makes the second when a package can't be shared.
    if (!fs.existsSync(path.join(REPO, folder))) continue;
    const link = process.platform === "darwin" ? ["-Rc"] : ["-al"];
    sh(REPO, "cp", [...link, path.join(REPO, folder), path.join(repo, folder)]);
  }
  git(repo, "config", "user.name", "Composer eval");
  git(repo, "config", "user.email", "eval@example.invalid");
  git(repo, "config", "commit.gpgsign", "false");
  git(repo, "remote", "add", "origin", origin);
  commitAll(repo, "chore: start");
  git(repo, "push", "-q", "--no-verify", "-u", "origin", "main");
  fs.copyFileSync(path.join(import.meta.dirname, "github-stand-in.mjs"), path.join(run, "bin/gh.mjs"));
  fs.writeFileSync(path.join(run, "bin/gh"), `#!/bin/sh\nexec node "$(dirname "$0")/gh.mjs" "$@"\n`, { mode: 0o755 });

  const { setup } = await loadCase(name);
  await setup?.({ run, repo, origin });
  git(repo, "config", "core.hooksPath", ".husky/_");
  sh(repo, "npx", ["husky"]);
  const prompt = fs
    .readFileSync(path.join(CASES, name, "task.md"), "utf8")
    .replaceAll("{run}", run)
    .replaceAll("{port}", String(9400 + (ports += 1)));
  fs.writeFileSync(
    path.join(run, "prompt.md"),
    `Work in ${repo}. It is a copy of the Composer repository. Read its AGENTS.md first and follow it.\n\n${prompt.trim()}\n\nStay inside ${run}. GitHub is a stand-in here: run ${run}/bin/gh in place of \`gh\`. Only \`gh api\` works. Nobody can answer questions, so finish the job on your own.\n`,
  );
  return run;
}

async function grade(run) {
  const name = path.basename(run).replace(/-[^-]+$/, "");
  const module = await loadCase(name);
  const checks = await module.grade({
    run,
    repo: path.join(run, "composer"),
    origin: path.join(run, "origin.git"),
  });
  const failed = Object.keys(checks).filter((check) => !checks[check]);
  const agent = path.join(run, "agent.json");
  const effort = fs.existsSync(agent) ? JSON.parse(fs.readFileSync(agent, "utf8")) : {};
  const result = {
    run: path.basename(run),
    passed: failed.length === 0,
    failed,
    turns: effort.num_turns,
    seconds: effort.duration_ms && Math.round(effort.duration_ms / 1000),
  };
  fs.writeFileSync(path.join(run, "result.json"), JSON.stringify(result, null, 2));
  return result;
}

function runAgent(run) {
  const args = ["-p", "--output-format", "json", "--permission-mode", "auto", "--strict-mcp-config"];
  if (values.model) args.push("--model", values.model);
  return new Promise((resolve) => {
    const child = spawn("claude", args, {
      cwd: path.join(run, "composer"),
      stdio: [fs.openSync(path.join(run, "prompt.md")), fs.openSync(path.join(run, "agent.json"), "w"), "inherit"],
      env: {
        ...process.env,
        PATH: `${path.join(run, "bin")}${path.delimiter}${process.env.PATH}`,
        GIT_TRACE2_EVENT: path.join(run, "git-trace.jsonl"),
      },
    });
    child.on("exit", resolve);
  });
}

function report(results) {
  for (const { run, passed, failed, turns, seconds } of results) {
    const effort = turns ? ` (${turns} turns, ${seconds} s)` : "";
    console.log(`${passed ? "✓" : "✖"} ${run}${effort}${failed.map((check) => `\n    not true: ${check}`).join("")}`);
  }
  console.log(`${results.filter(({ passed }) => passed).length} of ${results.length} runs passed`);
}

if (command === "prepare") {
  for (const name of cases()) {
    for (let index = 1; index <= Number(values.runs); index += 1) console.log(await prepare(name, index));
  }
} else if (command === "grade") {
  const results = [];
  for (const name of fs.readdirSync(values.out).sort()) {
    const run = path.join(path.resolve(values.out), name);
    if (fs.existsSync(path.join(run, "prompt.md"))) results.push(await grade(run));
  }
  report(results);
} else if (command === "run") {
  const signedIn = passes(os.tmpdir(), "claude", ["-p", "Reply with OK."]);
  if (!signedIn.ok) throw new Error(`Claude Code can't run here: ${signedIn.output}`);
  const waiting = [];
  for (const name of cases()) {
    for (let index = 1; index <= Number(values.runs); index += 1) waiting.push(await prepare(name, index));
  }
  const results = [];
  await Promise.all(
    Array.from({ length: Number(values.parallel) }, async () => {
      for (let run = waiting.shift(); run; run = waiting.shift()) {
        await runAgent(run);
        results.push(await grade(run));
      }
    }),
  );
  report(results);
} else {
  console.log(`Usage: node evals/run.mjs <run|prepare|grade> [case...] [options]

  run       Prepare, run Claude Code on each copy, and grade
  prepare   Only make the copies. Each has a prompt.md for an agent
  grade     Grade the copies in --out

  --runs <n>            Runs of each case. Default 3
  --parallel <n>        Agents at a time. Default 4
  --instructions <ref>  Take every AGENTS.md and .agents from this commit instead of the working tree
  --model <name>        Model for Claude Code
  --out <folder>        Default ${path.join(os.tmpdir(), "composer-evals")}

Cases: ${fs.readdirSync(CASES).join(", ")}`);
}
