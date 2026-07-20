# Commit messages

All commit messages must follow [Conventional Commits v1.0.0](https://www.conventionalcommits.org/en/v1.0.0/).

Format: `<type>[optional scope]: <description>`

Common types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`.

Breaking changes: append `!` after the type/scope (e.g. `feat!:`) or include a `BREAKING CHANGE:` footer in the commit body.

# Git / main branch

Never push commits directly to `main`. Always work on a feature branch and open a pull request.

Do not merge your own PR into `main` unless the user explicitly asks you to.

# Agent delegation

Delegate small, well-scoped implementation tasks to the `composer-2.5` model.

Planning, tracking, coordination, architecture decisions, and final synthesis stay with the parent session's current default frontier model. Do not hardcode a frontier-model slug.
