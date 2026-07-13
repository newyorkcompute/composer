# Commit messages

All commit messages must follow [Conventional Commits v1.0.0](https://www.conventionalcommits.org/en/v1.0.0/).

Format: `<type>[optional scope]: <description>`

Common types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`.

Breaking changes: append `!` after the type/scope (e.g. `feat!:`) or include a `BREAKING CHANGE:` footer in the commit body.

# Agent delegation

Delegate small, well-scoped implementation tasks to the `composer-2.5` model.

Planning, tracking, coordination, architecture decisions, and final synthesis stay with the parent session's current default frontier model. Do not hardcode a frontier-model slug.
