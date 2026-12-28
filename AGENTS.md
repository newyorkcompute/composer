# Composer

An AI desktop DAW: Electron, React, and Tone.js. The aim is a "Cursor for music": drag in audio, loop it, generate with AI, and keep refining.

- Audio comes first. Don't expand the MIDI features unless asked.
- Prefer a simple, smooth experience over more options.

# Rules for each part

Each folder below has its own `AGENTS.md`. Before you plan, change or review anything in one, open that file, even if you only use the shell: agents load it on their own only when they open a file there with their reading or editing tool. Open it again if your conversation was summarized since.

| Folder | What it holds |
| --- | --- |
| [`apps/desktop`](apps/desktop/AGENTS.md) | The app |
| [`apps/web`](apps/web/AGENTS.md) | The website, accounts, billing and the AI service. Also the rules for Stripe, Supabase, Vercel and Next.js |
| [`packages/song`](packages/song/AGENTS.md) | The song format and its editing rules |
| [`packages/listen`](packages/listen/AGENTS.md) | Listening to audio: tempo, key, chords, notes |
| [`packages/ai-music`](packages/ai-music/AGENTS.md) | The first part of the AI music code: Lyria, ElevenLabs and ACE Music |
| [`packages/assistant`](packages/assistant/AGENTS.md) | What the chat tells a model |
| [`packages/cloud`](packages/cloud/AGENTS.md) | How the app talks to our server |
| [`packages/database`](packages/database/AGENTS.md) | The tables behind accounts, credits and AI spending |
| [`packages/ui`](packages/ui/AGENTS.md) | Knobs, faders, buttons, menus, dialogs and colors. Also the rules for `ui-sdk` and shadcn |
| [`packages/effects`](packages/effects/AGENTS.md) | The sound of our own effects |
| [`packages/engine`](packages/engine/AGENTS.md) | The native audio engine |

Every color, in the app and on the website, is a token from `packages/ui/src/theme.css`. Its rules are in [`packages/ui`](packages/ui/AGENTS.md#colors).

# Ask first

- Gemini, Lyria, ElevenLabs, ACE Music and OpenAI requests cost money. Ask before making real ones.
- Ask the user before a production deploy, a paid upgrade, or a change to live Stripe or Supabase data.
- Don't put secrets in a command, as some `vercel env add --value` examples do. Read them from a file or stdin.

# Commits and branches

- Follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/): `<type>[optional scope]: <description>`. Mark breaking changes with `!` or a `BREAKING CHANGE:` footer.
- Never push to `main`. Work on a feature branch and open a pull request.
- Several PRs can be open at once, each on its own branch.

# Pull requests

GitHub only makes sure that changes reach `main` through a pull request, and that nobody force-pushes or deletes it. It lets you merge without a review, with failing checks or with open comments, so check the rest yourself.

- Before opening a PR, review the branch with `.agents/skills/thermo-nuclear-code-quality-review/SKILL.md`. Read the file directly: agents can't start that skill by name.
- When you work for the maintainer, `siddharthkul`, merge your own PR once CI is green and its comments are resolved. They have agreed to this for every PR, so don't ask each time. When you work for anyone else, leave the merge to the maintainer.
- Before merging, wait for CI (all three `verify` jobs) and the `CodeRabbit` check to finish on the latest commit. `verify` does not run on PRs that only change docs or skills.
- If the `CodeRabbit` check hasn't appeared after 5 minutes, or says that the review was skipped or paused, comment `@coderabbitai review` once. If CodeRabbit reports a review or usage limit or a failed review, or none has started 5 minutes after your comment, merge without its review.
- Triage every CodeRabbit finding. Fix valid ones on the branch, and say briefly why any other is invalid. A passing `CodeRabbit` check is not approval: it also passes when no review ran.

# Commands

Run tasks from the repo root with `npm run <task>`: `dev`, `dev:web`, `test`, `typecheck`, `lint`, `knip`, `doctor:changed`. Checks run in stages, to save CI minutes:

- **Commit:** lint on the staged files.
- **Push:** `typecheck`, `knip`, `doctor:changed`, which blocks new React Doctor warnings, and `test:changed`, which runs the tests related to your changes. Checks that passed on the same files are not run again.
- **Pull request:** lint, the push checks, all unit tests and the song tests. This is what a merge waits for, because hooks can be skipped.
- **Nightly on `main`, if it changed:** everything, plus `test:coverage`, which fails below the limits in each project's `vitest.config.ts`, `audit:ui`, `audit:web` and `test:random`. Merges to `main` don't start a run of their own.

`npm run knip` finds unused code. CI fails on unused files and on unused or unlisted dependencies. Unused exports only warn for now. Before deleting a finding, check that nothing loads it by name; if something does, tell Knip about it in `knip.jsonc`.

# Verification

For a change the user can see or hear, run the app with the `verify-composer` skill, which also starts it in a cloud container, and attach screenshots or a short video to the PR. `gh api` can't upload images. Then give them to the user with your reply instead, and don't commit them. Tests and CI are enough for changes with no visible behavior.

After a change to playback, export, import or project files, run `npm run test:songs`. It makes songs in the packaged app through its real controls, then checks the exported audio and that nothing is lost on reopening. The unit tests use a fake audio engine and can't hear a difference.

After an interface change, run `npm run audit:ui`. Pull requests don't run it, so a problem you miss shows up only that night. It scores accessibility and load speed with axe and Lighthouse and fails on new findings. The `ui-audit` skill explains the results. Add a scene for each new panel, menu or dialog.

Every night `npm run test:random` uses the packaged app at random. [`apps/desktop/AGENTS.md`](apps/desktop/AGENTS.md#random-test) says what to do when it fails.

# Agent delegation

In Cursor, delegate small, well-scoped implementation tasks to the `composer-2.5` model. Planning, architecture decisions, and final synthesis stay with the parent session's model. Do not hardcode a frontier-model slug.

# Skills

Skills live in `.agents/skills/<name>/SKILL.md` and subagents in `.agents/agents/<name>.md`. Add new ones there only. `.cursor/skills`, `.cursor/agents`, and `.claude/skills` are symlinks to those folders, so keep them committed.

Rules for one part of the repo go in that folder's `AGENTS.md`, and only what every change needs goes here.

Agents that make the same mistake in several threads need a better tool or a clearer line here. `evals/` replays such mistakes. Its README explains how to add one, and how to compare runs before and after a change to an `AGENTS.md` or a skill.
