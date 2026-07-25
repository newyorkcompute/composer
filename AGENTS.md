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

# Agent delegation

Delegate small, well-scoped implementation tasks to the `composer-2.5` model.

Planning, tracking, coordination, architecture decisions, and final synthesis stay with the parent session's current default frontier model. Do not hardcode a frontier-model slug.
