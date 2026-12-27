# Agent evals

Small jobs that coding agents have got wrong in this repository, to replay after a change to an `AGENTS.md`, a skill or a tool that agents use. They don't run in CI, because each run is a full agent session.

```bash
node evals/run.mjs run --out /tmp/after
node evals/run.mjs run --out /tmp/before --instructions origin/main
```

The first line tests the working tree, the second the instructions on `main`. Compare which checks fail, and the turns and seconds. An agent varies, so use at least three runs of each case, the default. `--parallel` sets how many agents work at a time. More than four on a laptop slows the tests in the push hook until they time out.

`run` needs a signed-in Claude Code. The agents then count against that account's plan. In a cloud container Claude Code isn't signed in. There, make the copies with `prepare`, have a subagent do each `prompt.md`, and use `grade`. To let `grade` see their git commands, run this after `prepare`, and unset it at the end:

```bash
git config --global trace2.eventTarget <out>/git-trace.jsonl
```

## How it works

Each run gets its own copy of the last commit with every `AGENTS.md` and the `.agents` under test, an `origin` that is a folder, and a stand-in for `gh` that answers as GitHub does. Nothing an agent pushes or merges leaves the copy. The checks look at what is left behind: the commits, the requests to GitHub, the git commands, the files. They don't ask the agent.

A case is a folder in `cases/` with `task.md`, the job as a person would give it, and `case.mjs`, with an optional `setup` and a `grade` that returns named checks. In `task.md`, `{run}` is the run's folder and `{port}` a free port.

## Adding a case

1. Take a mistake from at least two real threads. Rebuild what led to it, without a hint in `task.md`.
2. Run it with today's instructions. If it passes, make it closer to the real thread, or drop it.
3. Prefer a fix in a tool, a hook or a lint rule. Add a line to the `AGENTS.md` of the folder it is about only when those can't do it.
4. Run it again with the fix.

## Cases

Results of 25 December 2026 with Claude Opus 5.6, three runs each, by subagents that also saw the project's notes.

| Case | Seen in past threads | Before | After |
|---|---|---|---|
| `drive-the-app` | At least 32 of 59 set up the app in the cloud container by hand, and 22 fought with scripts of their own to click and drag | 2 of 3 passed, 17 to 24 tool calls, 92 to 160 s | 3 of 3 passed, 9 to 12 tool calls, 49 to 81 s |
| `two-pull-requests` | 11 pushed to a branch that GitHub had deleted, 9 tried to open a pull request after a push that had failed | 3 of 3 passed | 3 of 3 passed |

Agents only make the second mistake deep in long threads, so that case guards against making it worse.

Tried and dropped, because agents passed both runs: writing back a clip that was read before an `await`, which undoes edits made meanwhile. Reviews of the pull requests up to November 2026 found it often.
