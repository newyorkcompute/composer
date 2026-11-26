# Commit messages

All commit messages must follow [Conventional Commits v1.0.0](https://www.conventionalcommits.org/en/v1.0.0/).

Format: `<type>[optional scope]: <description>`

Common types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`.

Breaking changes: append `!` after the type/scope (e.g. `feat!:`) or include a `BREAKING CHANGE:` footer in the commit body.

# Git / main branch

Never push commits directly to `main`. Always work on a feature branch and open a pull request.

Do not merge your own PR into `main` unless the user explicitly asks you to.

# Pull requests / Bugbot

When opening or merging a PR:

- Wait for both required CI (`verify`) and Cursor Bugbot to finish before merging.
- Triage every Bugbot finding before merge: fix valid issues on the branch; for invalid or unclear findings, say so briefly (PR comment or chat) rather than merging past them silently.
- Do not treat a Bugbot `COMMENTED` / `NEUTRAL` check as approval. “CI green” means verify (and any other required checks) plus Bugbot triage complete—not verify alone.

# Verification

For a change the user can see (UI, playback, or other behavior), run it and attach screenshots or a short video in the PR. Use the `verify-this` and `control-ui` skills.

A lockfile bump, workflow-only change, or other change with no visible behavior can rely on tests and CI.

Before opening a PR, run the `thermo-nuclear-code-quality-review` skill on the branch's changes.

# Agent delegation

Delegate small, well-scoped implementation tasks to the `composer-2.5` model.

Planning, tracking, coordination, architecture decisions, and final synthesis stay with the parent session's current default frontier model. Do not hardcode a frontier-model slug.

# Agent skills and subagents

Project skills live in `.agents/skills/<skill-name>/SKILL.md` (Cursor and Codex read that path natively), and project custom subagents live in `.agents/agents/<agent-name>.md`.

`.cursor/skills/` and `.cursor/agents/` are symlinks into `.agents/` so Cursor discovers project custom subagents and shares one copy of skills without duplication:

```bash
mkdir -p .cursor
ln -sfn ../.agents/skills .cursor/skills
ln -sfn ../.agents/agents .cursor/agents
```

When adding a new skill or subagent, put it under `.agents/skills/` or `.agents/agents/` only. Do not duplicate folders under `.cursor/`. Keep those symlinks committed; if either is missing or broken, recreate it with the commands above.

# UI SDK

Before using `ui-sdk`, follow the `ui-sdk` skill if it's installed, and read `node_modules/@ui-sdk/react/docs/llms.txt`. To build a new component, also search `node_modules/@ui-sdk/react/docs/core.md` by heading, and read `rendering.md` next to it.


<!-- nx configuration start-->
<!-- Leave the start & end comments to automatically receive updates. -->

## General Guidelines for working with Nx

- For navigating/exploring the workspace, invoke the `nx-workspace` skill first - it has patterns for querying projects, targets, and dependencies
- When running tasks (for example build, lint, test, e2e, etc.), always prefer running the task through `nx` (i.e. `nx run`, `nx run-many`, `nx affected`) instead of using the underlying tooling directly
- Prefix nx commands with the workspace's package manager (e.g., `pnpm nx build`, `npm exec nx test`) - avoids using globally installed CLI
- You have access to the Nx MCP server and its tools, use them to help the user
- For Nx plugin best practices, check `node_modules/@nx/<plugin>/PLUGIN.md`. Not all plugins have this file - proceed without it if unavailable.
- NEVER guess CLI flags - always check nx_docs or `--help` first when unsure

## Scaffolding & Generators

- For scaffolding tasks (creating apps, libs, project structure, setup), ALWAYS invoke the `nx-generate` skill FIRST before exploring or calling MCP tools

## When to use nx_docs

- USE for: advanced config options, unfamiliar flags, migration guides, plugin configuration, edge cases
- DON'T USE for: basic generator syntax (`nx g @nx/react:app`), standard commands, things you already know
- The `nx-generate` skill handles generator discovery internally - don't call nx_docs just to look up generator syntax


<!-- nx configuration end-->
