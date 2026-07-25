# Contributing to Composer

Thanks for helping improve Composer. This guide is the shortest path from clone to a useful contribution.

## Development setup

Prerequisites: Node.js 20.19+ and npm.

```bash
npm install
npm run dev
```

Useful checks before opening a PR:

```bash
npm run typecheck
npm run lint
npm test
npm run smoke
npm run doctor
```

`npm run doctor` runs React Doctor against `apps/desktop` (advisory; not required for PRs yet).

The desktop app lives in `apps/desktop`. Manual and packaged-app checks are in [`DESKTOP_SMOKE.md`](DESKTOP_SMOKE.md).

### Optional AI planner

Copy `.env.example` to `.env` and set `OPENAI_API_KEY` if you need the OpenAI intent planner. Leave it unset to use local keyword matching.

## How to contribute

1. Bugs: open an issue with steps to reproduce, expected vs actual behavior, and OS / Node versions.
2. Features: for larger ideas, open an issue first so we can agree on scope.
3. Pull requests: keep changes focused. Prefer Conventional Commits (`feat:`, `fix:`, `docs:`, and so on).

### Pull request checklist

- [ ] `npm run typecheck`, `npm run lint`, and `npm test` pass
- [ ] Behavior change is covered by a test or a short note in the PR
- [ ] Docs / README updated when user-facing behavior changes
- [ ] No secrets (API keys, `.env`) committed

## Project layout

```text
apps/desktop/     Electron main + renderer DAW UI
docs/assets/      README and social imagery
.github/          CI and issue / PR templates
```

## Code of Conduct

By participating, you agree to uphold our [Code of Conduct](CODE_OF_CONDUCT.md).

## Questions

Open a GitHub issue if setup or the contribution process is unclear.
